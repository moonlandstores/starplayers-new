import React,{useState,useEffect} from 'react';
import {api} from './practice';
import {marketNames,ResultLine,RoundTimes,predictionNames} from './games/matka/MatkaGame';
const fields=[['startsAt','Predictions open','10:00'],['openCutoffAt','Open / Jodi cutoff','15:30'],['scheduledOpenAt','Open result time','15:45'],['closeCutoffAt','Close cutoff','17:30'],['scheduledCloseAt','Close result time','17:45']];
const todayIST=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const formatIST=t=>new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST';
const coins=n=>Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2});
function Analytics({data}){
 if(!data)return null;
 return <section className="mp-admin-analytics"><h3>Practice round report</h3><div className="mp-admin-stats">
  {[["Round participants",data.participantCount],["Entries",data.totalEntries],["Play credits used",coins(data.usedCoins)],["Play credits returned",coins(data.returnedCoins)]].map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}
 </div><p className="mp-muted">Round participants are not a live online-user count. No payment wallet is involved.</p>
 {data.finalized?<div className="mp-audit-list"><h4>Completed player records</h4>{data.users?.length?data.users.map(u=><details key={u.id} className="mp-player-detail"><summary>{u.name} · {u.entries.length} entries · {coins(u.usedCoins)} credits used</summary><div className="mp-entrylist">{u.entries.map((e,i)=><div key={i}><strong>{predictionNames[e.type]} · {e.number}<small>{e.at?formatIST(e.at):'—'}</small></strong><span>{e.status} · Used {coins(e.spentCoins)} · Returned {coins(e.returnedCoins)}</span></div>)}</div></details>):<p>No entries.</p>}</div>:<p className="mp-muted">Detailed records are available after final result publication to keep results independent of selections.</p>}
 </section>;
}
function Market({item,reload}){
  const [value,setValue]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [date,setDate]=useState(todayIST),[times,setTimes]=useState(()=>Object.fromEntries(fields.map(([k,,v])=>[k,v])));
  const schedule=Object.fromEntries(fields.map(([k])=>[k,Date.parse(date+'T'+times[k]+':00+05:30')]));
  const valid=fields.every(([k],i)=>Number.isFinite(schedule[k])&&(i===0||schedule[k]>schedule[fields[i-1][0]]));
  const r=item.round, closing=r?.result?.OPEN_PANNA!=null, scheduled=!!r?.startsAt;
  const label=closing?'Close panna':'Open panna';
  const earliest=closing?r?.closeAvailableAt:scheduled?r?.scheduledOpenAt:null;
  const ready=(!earliest||r?.serverNow>=earliest)&&(scheduled||r?.state==='locked');
  useEffect(()=>setValue(''),[r?.id,closing]);
  async function action(path,extra={}){
    setBusy(true);setMessage('');
    try{await api('/admin/matka/'+path,{market:item.market,id:r?.id,...extra});await reload();setMessage('Saved.');}
    catch(e){setMessage(e.message);}finally{setBusy(false);}
  }
  return <article className="mp-card">
    <h3>{marketNames[item.market]}</h3><p>Predictions: {r?.count||0}</p><ResultLine result={r?.result}/>
    {r&&<RoundTimes round={r}/>}
    {!r||r.state==='published'?<details open><summary>New practice round schedule (IST)</summary>
      <label>Round date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
      <div className="mp-admin-schedule">{fields.map(([k,label])=><label key={k}>{label}<input type="time" required value={times[k]} onChange={e=>setTimes(old=>({...old,[k]:e.target.value}))}/></label>)}</div>
      {!valid&&<p role="alert">Set all five times in chronological order.</p>}
      <p className="mp-muted">Open and Jodi stop at the Open cutoff. Close predictions remain available until their own cutoff. Timings cannot be changed after creating the round.</p>
      <button disabled={busy||!valid} onClick={()=>action('create',schedule)}>Create practice round</button>
    </details>:<>
      {!scheduled&&r.state==='open'&&<button disabled={busy} onClick={()=>action('lock')}>Lock legacy predictions</button>}
      {(scheduled||r.state==='locked')&&<form onSubmit={e=>{e.preventDefault();if(ready&&!busy&&value.length===3&&confirm('Publish '+label+' '+value+' for '+marketNames[item.market]+'?'))action(closing?'publish':'publish-open',closing?{close:value}:{open:value});}}>
        {earliest&&<p>{label} publication available: {formatIST(earliest)}</p>}
        <label>{label} (3 digits)<input value={value} onChange={e=>setValue(e.target.value.replace(/\D/g,'').slice(0,3))} disabled={!ready||busy} inputMode="numeric" pattern="[0-9]{3}" maxLength={3} required/></label>
        {value.length===3&&<p>{closing?'Close':'Open'} ank · {[...value].reduce((a,n)=>a+Number(n),0)%10}</p>}
        <button disabled={!ready||busy||value.length!==3}>Publish {label}</button>
      </form>}
    </>}
    <p role="status">{message}</p>
    <Analytics data={item.analytics}/>
  </article>;
}
export default function MatkaAdmin(){const [data,setData]=useState(null),[error,setError]=useState('');const reload=async()=>{setData(await api('/admin/matka'));setError('');};useEffect(()=>{reload().catch(e=>setError(e.message));const t=setInterval(()=>reload().catch(e=>setError(e.message)),5000);return()=>clearInterval(t);},[]);return <><h2>Matka practice schedules & results</h2><p className="sp-note">Set the five IST times before creating each practice round. Publish Open and Close results separately. Published results cannot be changed. Existing legacy rounds retain their previous lock and publication rules. Practice simulation only; no payment wallet changes. These are not verified market results.</p><button onClick={()=>reload().catch(e=>setError(e.message))}>Refresh rounds</button><p role="status">{error}</p><div className="mp-admin-grid">{data?.markets.map(item=><Market key={item.market} item={item} reload={reload}/>)}</div></>}
