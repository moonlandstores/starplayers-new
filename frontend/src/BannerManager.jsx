import React,{useEffect,useState} from 'react';
import {api} from './practice';
import './BannerManager.css';
const gameOptions=[['','Games lobby'],['ludo','Ludo'],['aviator','Aviator'],['snake','Snakes and Ladders'],['matka','Matka']];
const assetNames=['hero','ludo','aviator','snake','matka'];
export const defaultBanners={revision:'default',interval:4,enabled:true,slides:assetNames.map((asset,i)=>({id:asset,title:i===0?'Welcome to StarPlayers':gameOptions[i][1],asset,image:null,game:i===0?'':asset,enabled:true}))};
export const bannerSrc=s=>s.image||'/images/lobby-'+s.asset+'.webp';
async function compress(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024)throw Error('Select a JPG, PNG or WebP photo up to 15 MB.');
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();img.src=url;await img.decode();
  if(!img.naturalWidth||!img.naturalHeight)throw Error('Invalid image.');
  const canvas=document.createElement('canvas');
  let scale=Math.min(1,2560/Math.max(img.naturalWidth,img.naturalHeight));
  for(let i=0;i<5;i++){
   canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
   const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.fillStyle='#101420';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
   for(const quality of [.94,.90,.86,.82,.78]){
    let data=canvas.toDataURL('image/webp',quality);
    if(!data.startsWith('data:image/webp;'))data=canvas.toDataURL('image/jpeg',quality);
    const payload=data.split(',')[1]||'';
    const bytes=Math.floor(payload.length*3/4)-(payload.endsWith('==')?2:payload.endsWith('=')?1:0);
    if(bytes>0&&bytes<=500000)return data;
   }
   scale*=.85;
  }
  throw Error('Image could not fit the HD upload limit. Try a smaller photo.');
 }finally{URL.revokeObjectURL(url);}
}
export default function BannerManager(){
 const [config,setConfig]=useState(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[preview,setPreview]=useState('desktop');
 const load=async()=>{setBusy(true);setMessage('');try{setConfig(await api('/admin/banners'));}catch(e){setMessage(e.message);}finally{setBusy(false);}};
 useEffect(()=>{load();},[]);
 const patch=(id,fields)=>setConfig(c=>({...c,slides:c.slides.map(s=>s.id===id?{...s,...fields}:s)}));
 const move=(i,delta)=>setConfig(c=>{const slides=[...c.slides];[slides[i],slides[i+delta]]=[slides[i+delta],slides[i]];return {...c,slides};});
 async function photo(file,id){if(!file||busy)return;setBusy(true);setMessage('');try{const image=await compress(file);if(id)patch(id,{image,asset:null});else setConfig(c=>({...c,slides:[...c.slides,{id:crypto.randomUUID(),title:file.name.replace(/\.[^.]+$/,'').slice(0,80)||'New banner',asset:null,image,game:'',enabled:true}]}));}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 async function save(){setBusy(true);setMessage('');try{const slides=[];for(const slide of config.slides){let s=slide;if(typeof s.image==='string'&&s.image.startsWith('data:')&&s.image.length>0){const uploaded=await api('/admin/banners',{action:'uploadImage',image:s.image});s={...s,image:uploaded.image};}slides.push(s);}setConfig(await api('/admin/banners',{...config,slides,interval:Number(config.interval)}));setMessage('Saved. Homepage banners refresh automatically.');}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 if(!config)return <div className="bm"><h2>Banner management</h2><p role="status">{message||'Loading…'}</p><button disabled={busy} onClick={load}>Retry</button></div>;
 return <div className="bm"><h2>Banner management</h2><p className="sp-note">Recommended photo: 1920 × 720 px (8:3). HD uploads up to 2560 px and 500 KB after compression. Edges may be cropped to fill the banner.</p><div className="bm-settings"><label>Auto-change (seconds)<input type="number" min="2" max="60" step="1" value={config.interval} disabled={busy} onChange={e=>setConfig(c=>({...c,interval:e.target.value}))}/></label><label className="bm-check"><input type="checkbox" checked={config.enabled} disabled={busy} onChange={e=>setConfig(c=>({...c,enabled:e.target.checked}))}/> Show homepage slider</label></div><div className="bm-toolbar"><label className="bm-upload">+ Add photo<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||config.slides.length>=8} onChange={e=>{photo(e.target.files[0]);e.target.value='';}}/></label><button disabled={busy} onClick={()=>setConfig(c=>({...defaultBanners,revision:c.revision}))}>Restore defaults</button><button disabled={busy} onClick={load}>Reload</button></div><small>{config.slides.length}/8 banners · Changes apply after Save.</small><div className="bm-preview-controls"><button aria-pressed={preview==='mobile'} onClick={()=>setPreview('mobile')}>Mobile preview</button><button aria-pressed={preview==='desktop'} onClick={()=>setPreview('desktop')}>Laptop preview</button></div><div className="bm-list">{config.slides.map((s,i)=><article key={s.id} className="bm-item"><div className={'bm-preview '+preview}><img src={bannerSrc(s)} alt={s.title}/></div><div className="bm-fields"><label>Banner title<input maxLength={80} value={s.title} disabled={busy} onChange={e=>patch(s.id,{title:e.target.value})}/></label><label>Open on click<select value={s.game} disabled={busy} onChange={e=>patch(s.id,{game:e.target.value})}>{gameOptions.map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label><label className="bm-check"><input type="checkbox" checked={s.enabled} disabled={busy} onChange={e=>patch(s.id,{enabled:e.target.checked})}/> Active</label><div className="bm-toolbar"><label className="bm-upload">Replace photo<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>{photo(e.target.files[0],s.id);e.target.value='';}}/></label><button disabled={busy||i===0} onClick={()=>move(i,-1)} aria-label="Move banner up">↑</button><button disabled={busy||i===config.slides.length-1} onClick={()=>move(i,1)} aria-label="Move banner down">↓</button><button className="sp-danger" disabled={busy} onClick={()=>setConfig(c=>({...c,slides:c.slides.filter(v=>v.id!==s.id)}))}>Delete</button></div></div></article>)}</div><button className="bm-save" disabled={busy||!Number.isInteger(Number(config.interval))||Number(config.interval)<2||Number(config.interval)>60||config.slides.some(s=>!s.title.trim())} onClick={save}>{busy?'Working…':'Save banner settings'}</button><p role="status" className="sp-message">{message}</p></div>;
}
