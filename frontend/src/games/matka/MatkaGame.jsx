import React,{useEffect,useMemo,useRef,useState} from 'react';
import {io} from 'socket.io-client';
import {Link,useParams,useLocation} from 'react-router-dom';
import {makePracticeLink,parsePracticeLink} from './practiceShare.js';
import {api,refreshGameWallet,flushGameWallet} from '../../practice';
import './Matka.css';
import './MatkaPractice.css';

export const marketNames={kalyan:'Kalyan',mumbai:'Main Mumbai'};
export const predictionNames={OPEN:'Open',CLOSE:'Close',JODI:'Jodi',OPEN_PANNA:'Open panna',CLOSE_PANNA:'Close panna'};
const displayStatus={pending:'Pending',correct:'Win',incorrect:'Loss',cancelled:'Cancelled'};

export function ResultLine({result}){
  if(result && result.CLOSE_PANNA==null)return <div className="mp-result">{result.OPEN_PANNA} – {result.OPEN}* – ***<small>Open panna {result.OPEN_PANNA} · Open ank {result.OPEN} · Close pending</small></div>;
  return result
    ? <div className="mp-result">{result.OPEN_PANNA} – {result.JODI} – {result.CLOSE_PANNA}<small>Result • Open {result.OPEN} / Close {result.CLOSE}</small></div>
    : <p className="mp-muted">Result not published</p>;
}

const day=t=>{const d=new Date(t);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const key=p=>p.type+':'+p.number;
const ank=n=>[...n].reduce((a,b)=>a+Number(b),0)%10;

function Entries({entries=[]}){
  const [page,setPage]=useState(0);
  const pageSize=10, pages=Math.max(1,Math.ceil(entries.length/pageSize));
  const current=Math.min(page,pages-1);
  if(!entries.length)return <p className="mp-muted">No predictions yet.</p>;
  return <div className="mp-records">
    <div className="mp-record-count">{entries.length} selections</div>
    <table className="mp-record-table">
      <thead><tr><th scope="col">Type / No.</th><th scope="col">Amount</th><th scope="col">Status</th></tr></thead>
      <tbody>{entries.slice(current*pageSize,(current+1)*pageSize).map((p,i)=><tr key={`${p.submissionId||''}:${key(p)}:${current*pageSize+i}`}>
        <td><span>{predictionNames[p.type]}</span><strong>{p.number}</strong></td>
        <td>{p.selectionCoins!=null?<><small>{p.spentCoins!=null?'Used':'Selected'}</small>₹{p.selectionCoins}</>:'—'}</td>
        <td><span className={'mp-state '+p.status}>{displayStatus[p.status]||p.status}</span>{p.spentCoins!=null&&p.status!=='pending'?<small>Returned ₹{p.returnedCoins||0}</small>:p.points?<small>+{p.points} points</small>:null}</td>
      </tr>)}</tbody>
    </table>
    {pages>1&&<div className="mp-record-pager" aria-label="Prediction pages"><button type="button" disabled={current===0} onClick={()=>setPage(current-1)}>‹ Prev</button><span>{current*pageSize+1}–{Math.min((current+1)*pageSize,entries.length)} / {entries.length}</span><button type="button" disabled={current===pages-1} onClick={()=>setPage(current+1)}>Next ›</button></div>}
  </div>;
}

function slipImage(round){
  const rows=round.predictions;
  const canvas=document.createElement('canvas');
  const width=1000, firstRow=242, rowHeight=46;
  const rowsEnd=firstRow+rowHeight*rows.length;
  canvas.width=width;
  canvas.height=rowsEnd+242;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('Canvas unavailable');
  const charcoal='#222222', panel='#333230', cream='#fff4de', ink='#38280f', gold='#efc570';
  const dateFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric'});
  const dateValue=[round.startsAt,round.scheduledOpenAt,rows[0]?.at,round.createdAt].find(v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&Number.isFinite(new Date(v).getTime()));
  const roundDate=dateValue==null?'Date unavailable':dateFormat.format(dateValue)+' (IST)';
  const rupees=n=>'₹'+n.toLocaleString('en-IN');
  function text(value,x,y,size,color,weight=500,align='left'){
    ctx.font=weight+' '+size+'px system-ui, sans-serif';
    ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(value,x,y);
  }
  function rounded(x,y,w,h,r){
    ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);
    ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);
    ctx.arcTo(x,y,x+w,y,r);ctx.closePath();
  }
  ctx.fillStyle=charcoal;ctx.fillRect(0,0,width,canvas.height);
  const goldFill=ctx.createLinearGradient(0,0,width,190);
  goldFill.addColorStop(0,'#b98129');goldFill.addColorStop(.32,'#f9dfa1');goldFill.addColorStop(.68,'#e9bc64');goldFill.addColorStop(1,'#c78c35');
  rounded(30,26,940,156,20);ctx.fillStyle=panel;ctx.fill();ctx.lineWidth=2;ctx.strokeStyle='#76613f';ctx.stroke();
  ctx.fillStyle=goldFill;ctx.fillRect(48,47,904,3);
  text('★ StarPlayers',62,101,42,goldFill,800);
  text('https://starplayers.onrender.com',64,132,21,cream,500);
  text(marketNames[round.market]||round.market||'Matka',936,96,35,cream,750,'right');
  text(roundDate,936,129,23,gold,650,'right');
  text('PRACTICE RECORD · NOT A CASH RECEIPT',64,163,19,gold,700);
  rounded(30,196,940,38,8);ctx.fillStyle=goldFill;ctx.fill();
  text('Type',52,223,22,ink,750);
  text('Number',500,223,22,ink,750,'center');
  text('Amount (virtual ₹)',948,223,22,ink,750,'right');
  let total=0,complete=true;
  rows.forEach((entry,i)=>{
    const top=firstRow+i*rowHeight, color=cream;
    rounded(30,top,940,rowHeight-3,7);ctx.fillStyle=i%2?'#292826':panel;ctx.fill();
    const amount=entry.selectionCoins??entry.spentCoins;
    if(amount==null)complete=false;else total+=amount;
    text(predictionNames[entry.type],52,top+30,24,color);
    text(String(entry.number),500,top+30,26,color,700,'center');
    text(amount==null?'—':rupees(amount),948,top+30,24,gold,650,'right');
  });
  text(rows.length+' selections',52,rowsEnd+43,23,cream);
  rounded(592,rowsEnd+12,378,48,9);ctx.fillStyle=goldFill;ctx.fill();
  text('Total',612,rowsEnd+44,24,ink,700);
  text(complete?rupees(total):'—',948,rowsEnd+44,28,ink,750,'right');
  // Gold brand seal: identifies this as a practice record, not a cash receipt.
  const sealX=500, sealY=rowsEnd+150;
  ctx.save();ctx.translate(sealX,sealY);ctx.scale(.72,.72);ctx.translate(-sealX,-sealY);
  const metallic=ctx.createLinearGradient(sealX-110,sealY-110,sealX+110,sealY+110);
  metallic.addColorStop(0,'#b88026');
  metallic.addColorStop(.25,'#ffe7a0');
  metallic.addColorStop(.5,'#dca240');
  metallic.addColorStop(.75,'#fff0b8');
  metallic.addColorStop(1,'#b88026');
  ctx.strokeStyle=metallic;
  for(const [radius,lineWidth] of [[108,5],[98,1.5]]){
    ctx.beginPath();ctx.arc(sealX,sealY,radius,0,Math.PI*2);ctx.lineWidth=lineWidth;ctx.stroke();
  }
  ctx.beginPath();
  for(let i=0;i<10;i++){
    const a=-Math.PI/2+i*Math.PI/5, r=i%2?12:27;
    const x=sealX+Math.cos(a)*r,y=sealY-47+Math.sin(a)*r;
    if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
  }
  ctx.closePath();ctx.fillStyle=metallic;ctx.fill();
  text('StarPlayers',sealX,sealY+6,29,metallic,750,'center');
  ctx.strokeStyle=gold;ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(sealX-65,sealY+17);ctx.lineTo(sealX+65,sealY+17);ctx.stroke();
  text('PRACTICE ONLY',sealX,sealY+40,17,'#ffe7a0',700,'center');
  text('NOT A CASH RECEIPT',sealX,sealY+61,13,'#ffe7a0',600,'center');
  ctx.restore();
  const url=canvas.toDataURL('image/png');
  const bytes=Uint8Array.from(atob(url.split(',')[1]),c=>c.charCodeAt(0));
  return new Blob([bytes],{type:'image/png'});

}

const timeIST=value=>value?new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'numeric',minute:'2-digit',hour12:true}).format(value):'Not scheduled';
const openTypes=['OPEN','OPEN_PANNA','JODI'];
const closeTypes=['CLOSE','CLOSE_PANNA'];
function allowedTypes(round,now){
  if(!Number.isFinite(now)||!round||round.state!=='open')return [];
  if(!round.startsAt)return Object.keys(predictionNames);
  if(now<round.startsAt)return [];
  return [...(now<round.openCutoffAt&&!round.result?.OPEN_PANNA?openTypes:[]),...(now<round.closeCutoffAt&&!round.result?.CLOSE_PANNA?closeTypes:[])];
}
function roundStatus(round,now){
  if(!round)return 'No round';
  if(round.state==='published')return 'Completed';
  if(!Number.isFinite(now))return 'Checking schedule';
  if(round.startsAt&&now<round.startsAt)return 'Upcoming';
  const available=allowedTypes(round,now);
  if(available.includes('OPEN'))return 'Open & Close available';
  if(available.includes('CLOSE'))return 'Close only';
  return round.result?'Awaiting Close result':'Awaiting Open result';
}
export function RoundTimes({round,now=round?.serverNow??Date.now()}){
  if(round?.startsAt){const available=allowedTypes(round,now);return <div className="mp-times mp-schedule"><div className="mp-start-time"><small>Predictions open (IST)</small><strong>{timeIST(round.startsAt)}</strong></div><div><small>Open / Jodi cutoff</small><strong>{timeIST(round.openCutoffAt)}</strong><small>{now<round.startsAt?'Upcoming':available.includes('OPEN')?'Accepting':'Closed'}</small></div><div><small>Close cutoff</small><strong>{timeIST(round.closeCutoffAt)}</strong><small>{now<round.startsAt?'Upcoming':available.includes('CLOSE')?'Accepting':'Closed'}</small></div><div><small>Open result</small><strong>{timeIST(round.scheduledOpenAt)}</strong><small>{round.openPublishedAt?'Published '+timeIST(round.openPublishedAt):'Scheduled'}</small></div><div><small>Close result</small><strong>{timeIST(round.scheduledCloseAt)}</strong><small>{round.publishedAt?'Published '+timeIST(round.publishedAt):'Scheduled'}</small></div></div>}
  const open=round?.openPublishedAt||(round?.closeAvailableAt?round.closeAvailableAt-7200000:null);
  return <div className="mp-times"><div><small>Open result (IST)</small><strong>{timeIST(open||round?.scheduledOpenAt)}</strong><small>{open?'Published':round?.scheduledOpenAt?'Scheduled':'Set by admin'}</small></div><div><small>Close result (IST)</small><strong>{timeIST(round?.publishedAt||Math.max(round?.scheduledCloseAt||0,round?.closeAvailableAt||0))}</strong><small>{round?.publishedAt?'Published':round?.closeAvailableAt?'Earliest / scheduled':round?.scheduledCloseAt?'Scheduled':'Set by admin'}</small></div></div>;
}
// Market overview only: detailed schedule remains available in the round and admin views.
function compactMarketResult(result){
  const open=result?.OPEN_PANNA??'XXX';
  const close=result?.CLOSE_PANNA??'XXX';
  const jodi=result?.JODI??(result?.OPEN!=null?`${result.OPEN}X`:'XX');
  return `${open}-${jodi}-${close}`;
}
function compactMarketTime(value){
  if(!Number.isFinite(value)||value<=0)return 'Not scheduled';
  return new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true}).format(value).toUpperCase();
}
function CompactMarketCard({marketKey,name,round}){
  return <Link className="mp-market-link mp-market-compact" to={'/matka/'+marketKey} aria-label={`View ${name}`}>
    <div className="mp-compact-main"><span className="mp-compact-icon" aria-hidden="true">🗓️</span><div className="mp-compact-heading"><h2>{name}</h2><div className="mp-compact-result">{compactMarketResult(round?.result)}</div></div></div>
    <div className="mp-compact-times"><span>Open Time: <strong>{compactMarketTime(round?.scheduledOpenAt)}</strong></span><span>Close Time: <strong>{compactMarketTime(round?.scheduledCloseAt)}</strong></span></div>
  </Link>;
}
// Shared, read-only round header for both market detail pages.
function DetailRoundHeader({round,now}){
  const status=roundStatus(round,now);
  return <div className="mp-detail-round">
    <div className="mp-detail-head"><h3>Current Round</h3><span className="mp-detail-status">{status}</span></div>
    <div className="mp-detail-result">
      <small>Result</small>
      <strong>{compactMarketResult(round?.result)}</strong>
    </div>
    <div className="mp-detail-times" aria-label="Scheduled result times in IST">
      {[["Open Time",round?.scheduledOpenAt],["Close Time",round?.scheduledCloseAt]].map(([label,value])=><div className="mp-detail-time" key={label}>
        <span className="mp-detail-time-label"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>{label}</span>
        <strong>{compactMarketTime(value)}</strong>
      </div>)}
    </div>
  </div>;
}
function SlipActions({round}){
  const [preview,setPreview]=useState(null),[feedback,setFeedback]=useState(''),[showLink,setShowLink]=useState(false);
  const url=makePracticeLink(location.origin,round);
  useEffect(()=>{setPreview(null);setShowLink(false);setFeedback('');},[round.id,round.predictions.length]);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview);},[preview]);
  async function save(){
    try{
      const blob=slipImage(round),name='StarPlayers-'+round.market+'-'+round.id+'.png';
      const objectUrl=URL.createObjectURL(blob);setPreview(objectUrl);
      const a=document.createElement('a');a.href=objectUrl;a.download=name;document.body.append(a);a.click();a.remove();
      setFeedback('PNG requested. If needed, open the image to save.');
    }catch(e){setFeedback('Image unavailable. Please try again.');}
  }
  async function share(){
    if(!url)return;
    setShowLink(true);
    try{if(navigator.share){await navigator.share({title:'StarPlayers practice selections',text:'Review these practice selections before confirming.',url});return;}}catch(e){if(e.name==='AbortError')return;}
    try{await navigator.clipboard.writeText(url);setFeedback('Link copied.');}catch{setFeedback('Copy the link below.');}
  }
  return <><div className="mp-slip-actions"><button type="button" onClick={save}>Download image (PNG)</button>{url&&<button type="button" onClick={share}>Share latest selections</button>}</div>{preview&&<a className="mp-slip-preview" href={preview} target="_blank" rel="noopener noreferrer">Open image / long-press to save</a>}{showLink&&url&&<label>Share link (latest confirmation only)<input readOnly value={url} onFocus={e=>e.target.select()}/></label>}<p className="mp-muted" role="status">{feedback}</p></>;
}
export default function MatkaGame(){
  const loc=useLocation();
  const {market:raw}=useParams(),market=Object.hasOwn(marketNames,raw)?raw:null,historyPage=raw==='history';
  const [data,setData]=useState(null),[type,setType]=useState('OPEN'),[selected,setSelected]=useState([]),[selectionCoins,setSelectionCoins]=useState('10'),[filter,setFilter]=useState(''),[date,setDate]=useState(''),[marketFilter,setMarketFilter]=useState('all'),[busy,setBusy]=useState(false),[message,setMessage]=useState('');

  const reload=async()=>{await flushGameWallet();const d=await api('/matka/status');setData(d);if(d.simulation)await refreshGameWallet();};

  useEffect(()=>{
    let live=true;
    const tick=()=>api('/matka/status')
      .then(d=>{if(live){setData(d);if(d.simulation)refreshGameWallet().catch(()=>{});}})
      .catch(e=>{if(live)setMessage(e.message);});
    const socket=io({withCredentials:true,reconnection:true});
    socket.on('connect',()=>socket.emit('matka:watch'));
    socket.on('matka:updated',tick);
    const onVisible=()=>{if(document.visibilityState==='visible')tick();};
    document.addEventListener('visibilitychange',onVisible);
    window.addEventListener('online',tick);
    tick();
    const timer=setInterval(tick,15000);
    return()=>{live=false;clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);window.removeEventListener('online',tick);socket.removeAllListeners();socket.disconnect();};
  },[]);

  const round=data?.markets.find(m=>m.market===market)?.round;
  // Use the server epoch plus monotonic elapsed time, never the device wall clock.
  const [now,setNow]=useState(null);
  useEffect(()=>{
    const serverNow=data?.markets.find(m=>Number.isFinite(m.round?.serverNow))?.round.serverNow;
    if(!Number.isFinite(serverNow)){setNow(null);return;}
    const receivedAt=performance.now();
    const tick=()=>setNow(serverNow+Math.max(0,performance.now()-receivedAt));
    tick();const t=setInterval(tick,250);return()=>clearInterval(t);
  },[data]);
  const available=allowedTypes(round,now);
  const draftOpen=selected.every(p=>available.includes(p.type));
  useEffect(()=>{if(available.length&&!available.includes(type)){setType(available[0]);setFilter('');}},[available.join(','),type]);
  useEffect(()=>{setType('OPEN');setSelected([]);setSelectionCoins('10');setFilter('');setMessage('');},[market,round?.id]);

  const shared=useMemo(()=>parsePracticeLink(loc.search,market),[loc.search,market]);
  const saved=round?.predictions||[];
  const max=20;
  const draft=selected;
  const attempt=useRef(null);
  const submitting=useRef(false);
  const length=type==='JODI'?2:type.endsWith('PANNA')?3:1;
  const numbers=Array.from({length:length===3?1000:length===2?100:10},(_,i)=>String(i).padStart(length,'0')).filter(n=>n.includes(filter));
  const validCoins=/^\d{1,5}$/.test(selectionCoins)&&Number(selectionCoins)>=1&&Number(selectionCoins)<=10000;
  const sim=!!data?.simulation&&(!round||!!round.simulation);
  const total=draft.reduce((sum,p)=>sum+p.selectionCoins,0);

  const history=(data?.history||[]).filter(r=>(marketFilter==='all'||r.market===marketFilter)&&(!date||(r.predictions||[]).some(p=>day(p.at||r.createdAt)===date)));
  const [historyPageIndex,setHistoryPageIndex]=useState(0);
  useEffect(()=>setHistoryPageIndex(0),[marketFilter,date]);
  const historyPageSize=5, historyPageCount=Math.max(1,Math.ceil(history.length/historyPageSize));
  const historyCurrent=Math.min(historyPageIndex,historyPageCount-1);
  const historyEntries=history.flatMap(r=>(r.predictions||[]).filter(p=>!date||day(p.at||r.createdAt)===date));
  const totals=historyEntries.reduce((a,p)=>({used:a.used+(p.spentCoins||0),returned:a.returned+(p.returnedCoins||0),correct:a.correct+(p.status==='correct'?1:0),incorrect:a.incorrect+(p.status==='incorrect'?1:0)}),{used:0,returned:0,correct:0,incorrect:0});

  const simpleTypes=useMemo(()=>Object.entries(predictionNames),[]);

  function toggle(number){
    const p={type,number,selectionCoins:Number(selectionCoins)};
    setSelected(old=>{
      if(old.some(x=>key(x)===key(p)))return old.filter(x=>key(x)!==key(p));
      return validCoins&&old.length<max?[...old,p]:old;
    });
  }

  async function submit(e){
    e.preventDefault();
    if(submitting.current||!round||!draft.length||!draftOpen)return;
    submitting.current=true;
    setBusy(true);
    setMessage('');
    try{
      const signature=JSON.stringify([market,round.id,draft]);
      if(attempt.current?.signature!==signature)attempt.current={signature,id:crypto.randomUUID()};
      await api('/matka/predict',{market,id:round.id,predictions:draft,submissionId:attempt.current.id});
      attempt.current=null;
      setSelected([]);
      setMessage('Saved. Choose numbers for your next bet.');
      await reload();
    }catch(e){
      setMessage(e.message);
    }finally{submitting.current=false;setBusy(false);}
  }

  return <main className="mp-page">
    <div className="mp-wrap">
      <header className="mp-head">
        <Link to={market||historyPage?'/matka':'/'}>← {market||historyPage?'Markets':'Lobby'}</Link>
        <div className="mp-header-title"><h2>{historyPage?'Matka history':market?marketNames[market]:'MATKA'}</h2></div>
        <div className="mp-head-right">
          <div className="mp-header-balance" aria-live="polite" aria-label={data?.simulation?'Non-withdrawable practice balance':'Score'}>
            <strong>{!data?'—':data.simulation?'₹ '+Number(data.coins??0).toLocaleString('en-IN',{maximumFractionDigits:2}):Number(data.points??0).toLocaleString('en-IN')}</strong>
          </div>
          <Link to="/matka/history">History</Link>
        </div>
      </header>
      {data?.simulation&&<p className="mp-balance-note">Game credits · not withdrawable</p>}

      {historyPage ? (
        <section className="mp-card">
          <h3>Prediction history</h3>
          <div className="mp-history-filters">
            <label>Market<select value={marketFilter} onChange={e=>setMarketFilter(e.target.value)}><option value="all">All markets</option>{Object.entries(marketNames).map(([k,n])=><option key={k} value={k}>{n}</option>)}</select></label>
            <label>Date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
            <button onClick={()=>{setDate('');setMarketFilter('all');}}>Clear filters</button>
          </div>
          {data?.simulation&&<div className="mp-history-summary"><span>Used <b>{totals.used}</b></span><span>Returned <b>{totals.returned}</b></span><span>Net <b>{totals.returned-totals.used}</b></span><span>Wins / losses <b>{totals.correct} / {totals.incorrect}</b></span></div>}
          {history.length?history.slice(historyCurrent*historyPageSize,(historyCurrent+1)*historyPageSize).map(r=><article className="mp-history" key={r.id}><strong>{marketNames[r.market]} · {day(r.createdAt)}</strong><ResultLine result={r.result}/><Entries key={`${r.id}:${date}`} entries={(r.predictions||[]).filter(p=>!date||day(p.at||r.createdAt)===date)}/></article>):<p>No matching predictions.</p>}
          {historyPageCount>1&&<div className="mp-record-pager" aria-label="Round history pages"><button type="button" disabled={historyCurrent===0} onClick={()=>setHistoryPageIndex(historyCurrent-1)}>‹ Prev</button><span>Rounds {historyCurrent*historyPageSize+1}–{Math.min((historyCurrent+1)*historyPageSize,history.length)} / {history.length}</span><button type="button" disabled={historyCurrent===historyPageCount-1} onClick={()=>setHistoryPageIndex(historyCurrent+1)}>Next ›</button></div>}
        </section>
      ) : !market ? (
        <div className="mp-market-grid mp-market-grid-stack">{Object.entries(marketNames).map(([k,n])=><CompactMarketCard key={k} marketKey={k} name={n} round={data?.markets.find(m=>m.market===k)?.round}/>)}</div>
      ) : (
        <>
          <section className="mp-card">
            <DetailRoundHeader round={round} now={now}/>
            {shared&&<div className="mp-shared-draft"><strong>Shared practice selections</strong><p>{shared.rows.map(p=>predictionNames[p.type]+' '+p.number+' · ₹'+p.selectionCoins).join(' / ')}</p>{round?.id===shared.round&&shared.rows.every(p=>available.includes(p.type))?<button type="button" disabled={busy} onClick={()=>{setSelected(shared.rows);setMessage('Draft loaded. Review amounts and confirm only if you wish.');}}>Load selections</button>:<p>This round is closed or changed. Selections are view-only.</p>}</div>}
            {available.length>0 ? (
              <form className="mp-select-form" onSubmit={submit}>
                <div className="mp-type-tabs">{simpleTypes.map(([k,label])=><button type="button" key={k} aria-pressed={type===k} disabled={!available.includes(k)} onClick={()=>{setType(k);setFilter('');}}>{label}</button>)}</div>
                <p className="mp-muted mp-inline-note">Choose up to 20 numbers per confirmation.</p>

                <div className="mp-coins">
                  <strong>Choose amount (₹)</strong>
                  <div className="mp-coins-options">{[10,20,50,100].map(v=><button type="button" key={v} aria-pressed={Number(selectionCoins)===v} onClick={()=>setSelectionCoins(String(v))}>₹{v}</button>)}</div>
                  <label>Custom amount (₹)<input inputMode="numeric" maxLength={5} value={selectionCoins} onChange={e=>setSelectionCoins(e.target.value.replace(/\D/g,''))} placeholder="Enter amount"/></label>
                  {!validCoins&&<small role="alert">Enter 1 to 10,000.</small>}
                </div>

                {length===3&&<label className="mp-search">Search<input value={filter} inputMode="numeric" maxLength={3} onChange={e=>setFilter(e.target.value.replace(/\D/g,''))} placeholder="103"/></label>}

                <strong className="mp-step-title">Choose numbers</strong>
                <div className={'mp-number-grid '+(length>1?'mp-jodi':'')} key={type}>{numbers.map(n=>{const k=type+':'+n,active=draft.find(p=>key(p)===k);return <button type="button" key={n} aria-pressed={!!active} disabled={busy||!available.includes(type)||(!active&&(!validCoins||draft.length>=max))} onClick={()=>toggle(n)}>{n}{active&&<small>₹{active.selectionCoins}</small>}{length===3&&<small>Ank {ank(n)}</small>}</button>})}</div>

                <div className="mp-picked">
                  <strong>{draft.length}</strong> selected · ₹{draft.reduce((sum,p)=>sum+p.selectionCoins,0).toLocaleString()}
                  <div className="mp-draft">{draft.map(p=><button type="button" disabled={busy} key={key(p)} onClick={()=>setSelected(old=>old.filter(x=>key(x)!==key(p)))}>{predictionNames[p.type]} {p.number} · ₹{p.selectionCoins} ×</button>)}</div>
                </div>

                {sim&&total>data.coins&&<p role="alert">Insufficient playable balance.</p>}
                {!draftOpen&&<p role="alert">Some selected types have closed. Remove those selections to continue.</p>}<button disabled={busy||!draft.length||!draftOpen||(sim&&total>data.coins)}>{busy?'Saving…':'Confirm'}</button>
              </form>
            ) : (
              <p>{roundStatus(round,now)}. {round?.state==='published'?'All predictions settled.':round?.startsAt&&now<round.startsAt?'Predictions will open at the scheduled time.':round?.result?'Open predictions settled. Close and Jodi remain pending.':round?'Waiting for admin to publish the result.':'Waiting for admin to create a round.'}</p>
            )}
            <p role="status">{message}</p>
          </section>

          <section className="mp-card">
            <h3>Your saved predictions</h3>
            {saved.length>0&&<SlipActions round={round}/>}
            <Entries key={round?.id||market} entries={saved}/>
            <Link className="mp-history-link" to="/matka/history">View full prediction history →</Link>
          </section>
        </>
      )}
      {!market&&message&&<p role="status">{message}</p>}
    </div>
  </main>;
}
