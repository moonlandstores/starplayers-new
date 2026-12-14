'use strict';
const err=(status,message)=>Object.assign(Error(message),{status});
const thread=id=>`supportThreads/${id}`;
const msg=(id,n)=>`supportMessages/${id}_${n}`;
const imagePath=(id,n)=>`supportImages/${id}_${n}`;
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(id);
const day=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const safeUser=u=>({id:u.id,name:u.name||u.id,email:u.email||'',phone:u.phone||'',createdAt:u.createdAt||0});
function parseMessage(body={}){
 const text=typeof body.text==='string'?body.text.trim():'';
 if(text.length>2000)throw err(400,'Message is too long (max 2000 characters).');
 let image='';
 if(body.image){if(typeof body.image!=='string'||body.image.length>350000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(body.image))throw err(400,'Please upload a JPEG image under 250 KB.');
 const b=Buffer.from(body.image.split(',')[1],'base64');if(b.length>250000||b.length<4||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)throw err(400,'Invalid JPEG image.');image=body.image.split(',')[1];}
 if(!text&&!image)throw err(400,'Enter a message or attach an image.');
 return {text,image};
}
function botReply(text){
 if(/password|login|sign.?in|otp/i.test(text))return 'Please use the Forgot Password option on the login page if you cannot sign in. Never share your password or OTP here. A support agent can review your message.';
 if(/crash|slow|loading|not work|error|stuck|freeze/i.test(text))return 'Please share the screen where the issue occurs, your device and browser/app version. Hide personal or sensitive details in screenshots. Our support team can review this.';
 if(/deposit|withdraw|payment|utr|refund|balance/i.test(text))return 'Your message has been received for manual review. Please do not share passwords, OTPs, full bank details or payment credentials. An authorized support agent can respond here.';
 return 'Thanks for contacting StarPlayers Support. Your message is saved. A support agent can reply here. Please describe the issue and attach a screenshot if helpful.';
}
function supportService(store,clock=Date.now){
 async function send(id,actor,body,user){
  if(!validId(id))throw err(400,'Invalid user ID');
  const {text,image}=parseMessage(body);const requestId=body.requestId;
  if(typeof requestId!=='string'||!/^[a-zA-Z0-9_-]{12,80}$/.test(requestId))throw err(400,'Invalid message request');
  const dedupe=`supportRequests/${id}_${actor}_${requestId}`;
  return store.tx(async t=>{
   const [old,prior]=await Promise.all([t.get(thread(id)),t.get(dedupe)]);
   if(prior)return prior;
   if(actor==='admin'&&!old)throw err(404,'Conversation not found');
   const at=clock(),s=old?{...old}:{id,user:safeUser(user),createdAt:at,seq:0,userRead:0,adminRead:0,latestUser:0,latestStaff:0,status:'open'};
   if(actor==='user'&&s.lastUserAt&&at-s.lastUserAt<700)throw err(429,'Please wait briefly before sending again.');
   if(actor==='user')s.user=safeUser(user);
   const reopen=s.status==='resolved'; s.status='open';
   const append=(role,content,attachment='')=>{const n=++s.seq;t.set(msg(id,n),{id:n,actor:role,text:content,hasImage:!!attachment,at});if(attachment)t.set(imagePath(id,n),{base64:attachment});if(role==='user')s.latestUser=n;else s.latestStaff=n;};
   append(actor,text,image);
   if(actor==='user'){
    s.lastUserAt=at;
    if(!old||reopen||(!s.lastHumanAt&&at-(s.lastBotAt||0)>60000)){append('bot',botReply(text));s.lastBotAt=at;}
   }else{s.lastHumanAt=at;}
   s.updatedAt=at;s.preview=text.slice(0,180)||'Image attachment';t.set(thread(id),s);
   const result={ok:true,seq:s.seq};t.set(dedupe,result);return result;
  });
 }
 async function history(id,before,after){
  if(!validId(id))throw err(400,'Invalid user ID');const s=await store.get(thread(id));if(!s)return {thread:null,messages:[],hasOlder:false};
  let end=Number.isSafeInteger(before)&&before>0?Math.min(s.seq,before-1):s.seq;
  let start=Math.max(1,end-24);if(Number.isSafeInteger(after)&&after>=0){start=after+1;end=Math.min(s.seq,after+25);}
  const messages=await Promise.all(Array.from({length:Math.max(0,end-start+1)},(_,i)=>store.get(msg(id,start+i))));return {thread:s,messages:messages.filter(Boolean),hasOlder:start>1};
 }
 async function seen(id,actor,upto){if(!validId(id)||!Number.isSafeInteger(upto)||upto<0)throw err(400,'Invalid read marker');return store.tx(async t=>{const s=await t.get(thread(id));if(s){const k=actor==='admin'?'adminRead':'userRead';s[k]=Math.max(s[k]||0,Math.min(s.seq,upto));t.set(thread(id),s);}return {ok:true};});}
 async function resolve(id){if(!validId(id))throw err(400,'Invalid user ID');return store.tx(async t=>{const s=await t.get(thread(id));if(!s)throw err(404,'Conversation not found');s.status='resolved';s.updatedAt=clock();t.set(thread(id),s);return {ok:true};});}
 async function inbox(q={}){
  const query=String(q.q||'').trim().toLowerCase().slice(0,100);const date=String(q.date||'');const sort=q.sort==='old'?'old':'new';const status=q.status||'all';
  if(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date))throw err(400,'Invalid date');
  let cursor,rows=[],scanned=0;
  do{const p=await store.page('supportThreads',cursor);rows.push(...p.rows);scanned+=p.rows.length;cursor=p.next;}while(cursor&&scanned<1000);
  rows=rows.filter(s=>(!query||[s.id,s.user?.name,s.user?.email,s.user?.phone].some(v=>String(v||'').toLowerCase().includes(query)))&&(!date||day(s.updatedAt)===date)&&(status==='all'||status===s.status||(status==='unread'&&s.latestUser>s.adminRead)));
  rows.sort((a,b)=>(sort==='old'?a.updatedAt-b.updatedAt:b.updatedAt-a.updatedAt)||a.id.localeCompare(b.id));return {rows,partial:!!cursor};
 }
 async function attachment(id,n){if(!validId(id)||!Number.isSafeInteger(n)||n<1)throw err(400,'Invalid image');const a=await store.get(imagePath(id,n));if(!a)throw err(404,'Image not found');return Buffer.from(a.base64,'base64');}
 return {send,history,seen,resolve,inbox,attachment};
}
function supportRoutes({app,store,wrap,auth,rate,isAdmin}){
 const service=supportService(store);const staff=(req,res,next)=>{if(!isAdmin(req.player))throw err(403,'Admin access required');next();};
 const userGet=(p,fn)=>app.get('/api/support'+p,wrap(auth),rate(120,60000),wrap(fn));const userPost=(p,fn)=>app.post('/api/support'+p,wrap(auth),rate(30,60000),wrap(fn));
 const adminGet=(p,fn)=>app.get('/api/admin/support'+p,wrap(staff),rate(120,60000),wrap(fn));const adminPost=(p,fn)=>app.post('/api/admin/support'+p,wrap(staff),rate(30,60000),wrap(fn));
 userGet('/history',async(req,res)=>{const r=await service.history(req.player.id,Number(req.query.before),req.query.after===undefined?undefined:Number(req.query.after));res.json({...r,thread:r.thread?{seq:r.thread.seq,status:r.thread.status}:null});});
 userPost('/message',async(req,res)=>res.json(await service.send(req.player.id,'user',req.body,req.player)));
 userPost('/seen',async(req,res)=>res.json(await service.seen(req.player.id,'user',req.body.upto)));
 adminGet('/inbox',async(req,res)=>res.json(await service.inbox(req.query)));
 adminGet('/history',async(req,res)=>res.json(await service.history(req.query.id,Number(req.query.before),req.query.after===undefined?undefined:Number(req.query.after))));
 adminPost('/message',async(req,res)=>res.json(await service.send(req.body.id,'admin',req.body)));
 adminPost('/seen',async(req,res)=>res.json(await service.seen(req.body.id,'admin',req.body.upto)));
 adminPost('/resolve',async(req,res)=>res.json(await service.resolve(req.body.id)));
 const serve=async(res,id,n)=>{const bytes=await service.attachment(id,Number(n));res.set({'Content-Type':'image/jpeg','Content-Disposition':'inline','Cache-Control':'private, no-store'}).send(bytes);};
 userGet('/image',async(req,res)=>serve(res,req.player.id,req.query.n));adminGet('/image',async(req,res)=>serve(res,req.query.id,req.query.n));
}
module.exports={supportService,supportRoutes,parseMessage,botReply};
