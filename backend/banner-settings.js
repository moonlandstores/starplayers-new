'use strict';
const crypto=require('node:crypto');
const path='settings/banners';
const assets={hero:'Welcome to StarPlayers',ludo:'Ludo',aviator:'Aviator',snake:'Snakes and Ladders',matka:'Matka'};
const defaults=()=>({revision:'default',interval:4,enabled:true,slides:Object.entries(assets).map(([asset,title])=>({id:asset,title,asset,image:null,game:asset==='hero'?'':asset,enabled:true}))});
const fail=(status,message)=>Object.assign(new Error(message),{status});
const imagePrefix='/api/banners/image/';
const imageRef=/^\/api\/banners\/image\/([a-f0-9]{64})$/;
const imagePath=id=>'bannerImages/'+id;
const MAX_IMAGE=500000;
function decodeImage(data,max=MAX_IMAGE){
 if(typeof data!=='string'||data.length>Math.ceil(max/3)*4+32)throw fail(400,'Banner image is too large.');
 const m=/^data:image\/(jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
 if(!m)throw fail(400,'Upload a JPEG or WebP banner.');
 const bytes=Buffer.from(m[2],'base64');
 if(bytes.length<4||bytes.length>max||bytes.toString('base64')!==m[2])throw fail(400,'Invalid banner image.');
 const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes.at(-2)===255&&bytes.at(-1)===217;
 const webp=bytes.length>=20&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'&&['VP8 ','VP8L','VP8X'].includes(bytes.toString('ascii',12,16))&&bytes.readUInt32LE(4)+8===bytes.length;
 if(m[1]==='jpeg'?!jpeg:!webp)throw fail(400,'Invalid banner image.');
 return {type:m[1],bytes};
}
function normalize(body){
 if(!body||!Number.isInteger(body.interval)||body.interval<2||body.interval>60||typeof body.enabled!=='boolean'||!Array.isArray(body.slides)||body.slides.length>8)throw fail(400,'Choose 2–60 seconds and up to 8 banners.');
 const ids=new Set();const slides=body.slides.map(s=>{
 if(!s||typeof s.id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(s.id)||ids.has(s.id)||typeof s.title!=='string'||!s.title.trim()||s.title.length>80||typeof s.enabled!=='boolean'||!['','ludo','aviator','snake','matka'].includes(s.game))throw fail(400,'Invalid banner details.');ids.add(s.id);
 let asset=null,image=null;
 if(s.image){if(typeof s.image==='string'&&imageRef.test(s.image)){image=s.image;}else{decodeImage(s.image,85000);image=s.image;}}
 else {if(!Object.hasOwn(assets,s.asset))throw fail(400,'Choose a banner photo.');asset=s.asset;}
 return {id:s.id,title:s.title.trim(),asset,image,game:s.game,enabled:s.enabled};});
 const result={interval:body.interval,enabled:body.enabled,slides};if(Buffer.byteLength(JSON.stringify(result))>880000)throw fail(400,'Banner storage limit reached. Use smaller photos.');return result;
}
const load=async store=>await store.get(path)||defaults();
function bannerRoutes({app,store,wrap,adminAuth,rate,isAdmin}){
 const staff=wrap(adminAuth),adm=wrap((req,res,next)=>{if(!isAdmin(req.player))throw fail(403,'Admin access required');return next();});
 app.get('/api/banners',rate(90,60000),wrap(async(req,res)=>{const c=await load(store);if(req.query?.revision===c.revision)return res.json({revision:c.revision,unchanged:true});res.json({...c,slides:c.slides.filter(s=>s.enabled)});}));
 app.get('/api/banners/image/:id',rate(180,60000),wrap(async(req,res)=>{
  const id=req.params.id;if(!/^[a-f0-9]{64}$/.test(id))throw fail(404,'Banner not found.');
  const doc=await store.get(imagePath(id));if(!doc)throw fail(404,'Banner not found.');
  const {type,bytes}=decodeImage(doc.data);
  res.set('Content-Type','image/'+type);res.set('Cache-Control','public, max-age=86400, immutable');res.set('Content-Length',String(bytes.length));return res.send(bytes);
 }));
 app.get('/api/admin/banners',staff,adm,wrap(async(req,res)=>res.json(await load(store))));
 app.post('/api/admin/banners',staff,adm,rate(20,60000),wrap(async(req,res)=>{
  if(req.body?.action==='uploadImage'){
   const {type,bytes}=decodeImage(req.body.image);
   const id=crypto.createHash('sha256').update(type).update(bytes).digest('hex');
   await store.tx(async t=>{if(!await t.get(imagePath(id)))t.set(imagePath(id),{data:req.body.image,createdAt:Date.now()});});
   return res.json({image:imagePrefix+id});
  }
  const next=normalize(req.body);const result=await store.tx(async t=>{
   const c=await load(t);if(req.body.revision!==c.revision)throw fail(409,'Another admin updated banners. Reload before saving.');
   const refs=[...new Set(next.slides.map(s=>typeof s.image==='string'&&imageRef.exec(s.image)?.[1]).filter(Boolean))];
   const docs=await Promise.all(refs.map(id=>t.get(imagePath(id))));if(docs.some(d=>!d))throw fail(400,'Banner photo not found. Upload it again.');
   const saved={...next,revision:crypto.randomUUID()};t.set(path,saved);t.set('adminAudit/'+crypto.randomUUID(),{actor:req.player.id,action:'banner_settings_updated',at:Date.now(),count:saved.slides.length,interval:saved.interval});return saved;
  });res.json(result);
 }));
}
module.exports={bannerRoutes,normalize,defaults,decodeImage};
