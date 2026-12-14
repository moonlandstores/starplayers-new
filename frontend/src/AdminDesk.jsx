import React,{useEffect,useState} from 'react';
import {api} from './practice';
import {useDepositAttempt} from './useDepositAttempt';
import {launchUpiApp} from './upiLaunch';

const rs = n=>'₹'+Number(n).toLocaleString('en-IN',{maximumFractionDigits:2});
export function useDirectory(kind,revision) {
  const [items,setItems]=useState([]), [error,setError]=useState(''), [loading,setLoading]=useState(false);
  useEffect(()=>{
    let active=true;
    setItems([]);setError('');setLoading(Boolean(kind));
    if(kind)(async()=>{
      let cursor='',all=[];
      do{
        const page=await api('/admin/directory/'+kind+'?cursor='+encodeURIComponent(cursor));
        if(!active)return;
        all=all.concat(page.rows);cursor=page.next;
      }while(cursor);
      setItems(all);
    })().catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[kind,revision]);
  return {items,error,loading};
}
export function CustomerReport({id}){
  const [rows,setRows]=useState(null),[message,setMessage]=useState('');
  async function load(){setMessage('Loading…');try{setRows(await api('/admin/customer-games/'+id));setMessage('');}catch(e){setMessage(e.message);}}
  return <div><button onClick={rows?()=>setRows(null):load}>{rows?'Close report':'Game profit / loss'}</button>{message}
    {rows && (rows.length?<table><thead><tr>{['Game / source','Settled stake','Returned','Net','Open'].map(s=><th key={s}>{s}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.game+r.source}><td>{r.game}<small>{r.source}</small></td>{['staked','paid','net','pending'].map(k=><td key={k}>{rs(r[k])}</td>)}</tr>)}</tbody></table>:<p>No recorded activity.</p>)}</div>;
}
export function UtrDesk({cash,players,latest,action,busy}){
  const [rev,refresh]=useState(0),[query,setQuery]=useState(''),[term,search]=useState(''),[sort,order]=useState('new'),[state,filter]=useState('pending'),[reasons,setReasons]=useState({}),[limit,setLimit]=useState(50);
  const dir=useDirectory('deposits',rev);
  const names=useDirectory('players',0);
  const lookup=new Map([...names.items,...players].map(p=>[p.id,p.name]));
  const merged=new Map(dir.items.map(r=>[r.id,r]));
  latest.forEach(r=>merged.set(r.id,r));
  const rows=[...merged.values()].filter(r=>(state==='all'||(state==='history'?r.state!=='pending':r.state===state))&&[r.reference,r.utr,r.id,r.playerId,lookup.get(r.playerId),r.holder,r.alias].some(v=>String(v||'').toLowerCase().includes(term.trim().toLowerCase()))).sort((a,b)=>({high:b.amount-a.amount,low:a.amount-b.amount,old:a.at-b.at,new:b.at-a.at}[sort]||b.at-a.at));
  const decide=(r,decision)=>action(async()=>{await api(cash?'/admin/cash-deposit':'/admin/deposit',{id:r.id,decision,reason:reasons[r.id]||''});refresh(n=>n+1);});
  return <><h2>UTR requests</h2><form onSubmit={e=>{e.preventDefault();search(query);setLimit(50);}}><input aria-label="UTR search" placeholder="UTR, customer ID, name or UPI ID" value={query} onChange={e=>setQuery(e.target.value)}/><button>Search</button></form>
    <select aria-label="Sort requests" value={sort} onChange={e=>order(e.target.value)}>{Object.entries({new:'Newest',old:'Oldest',high:'Highest amount',low:'Lowest amount'}).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
    <div className="sp-actions">{['pending','approved','rejected','history','all'].map(v=><button key={v} aria-pressed={v===state} onClick={()=>{filter(v);setLimit(50);}}>{v}</button>)}</div>
    {dir.error|| (dir.loading?'Loading history…':'')}
    {rows.slice(0,limit).map(r=><article key={r.id}><strong>{rs(r.amount)} · {r.state}</strong><p>{r.utr||r.reference||r.id} · {lookup.get(r.playerId)||r.playerId} ({r.playerId}) · {new Date(r.at).toLocaleString()}</p><p>Merchant / UPI · {[r.holder,r.alias].filter(Boolean).join(' · ')||'Not recorded'}</p>{r.state==='pending'?<><input aria-label="Rejection reason" placeholder="Rejection reason" value={reasons[r.id]||''} onChange={e=>setReasons({...reasons,[r.id]:e.target.value})}/><button disabled={busy} onClick={()=>decide(r,'approved')}>Approve</button><button disabled={busy||!reasons[r.id]?.trim()} onClick={()=>decide(r,'rejected')}>Reject</button></>:<p>{r.reason} · {r.reviewedAt&&new Date(r.reviewedAt).toLocaleString()}</p>}</article>)}
    {rows.length>limit&&<button onClick={()=>setLimit(n=>n+50)}>Load more</button>}{!dir.loading&&!rows.length&&<p>No matching requests.</p>}</>;
}
export function FlightFee({game,superAdmin}){
  const [saved,setSaved]=useState(null),[value,setValue]=useState(''),[msg,setMsg]=useState('');
  useEffect(()=>{let alive=true;api('/admin/flight-fee/'+game).then(r=>{if(alive){setSaved(r.percent);setValue(String(r.percent));}}).catch(e=>{if(alive)setMsg(e.message);});return()=>{alive=false;};},[game]);
  async function save(e){e.preventDefault();try{const r=await api('/admin/flight-fee/'+game,{previous:saved,percent:Number(value)});setSaved(r.percent);setMsg(game==='matka'?'Saved for new Matka rounds.':'Saved for new bets.');}catch(err){setMsg(err.message);}}
  return <form onSubmit={save}><h3>{game==='matka'?'Matka commission':'Commission on winnings'}</h3><p>Commission is taken only from winnings above the amount staked. Existing rounds keep their saved rate.</p><label>Percent of winnings above stake<input type="number" min="0" max="30" required value={value} disabled={!superAdmin||saved===null} onChange={e=>setValue(e.target.value)}/></label>{superAdmin&&<button disabled={saved===null}>Save commission</button>}<p role="status">{msg}</p></form>;
}
export function FactoryReset(){
  const [open,setOpen]=useState(false),[typed,setTyped]=useState(''),[password,pw]=useState(''),[busy,working]=useState(false),[msg,show]=useState('');
  async function submit(e){e.preventDefault();working(true);try{await api('/admin/factory-reset',{confirmation:typed,password});setOpen(false);show('Database cleared. Restart every application instance.');}catch(err){show(err.message);}finally{pw('');setTyped('');working(false);}}
  return <section><button className="sp-danger" onClick={()=>setOpen(!open)}>Factory reset</button>{open&&<form onSubmit={submit}><p>This permanently deletes all application records in the configured database, including customers, wallets, payment history and games.</p><label>Type sudo delet<input value={typed} onChange={e=>setTyped(e.target.value)}/></label><label>Super Admin password<input type="password" value={password} onChange={e=>pw(e.target.value)}/></label><button disabled={typed!=='sudo delet'||!password||busy}>Delete database records</button></form>}<p role="status">{msg}</p></section>;
}
export function CashDeposits(){
  const [data,setData]=useState(null),[amount,setAmount]=useState('300'),[utr,setUtr]=useState(''),[msg,setMsg]=useState(''),[rev,refresh]=useState(0);
  useEffect(()=>{let alive=true;async function load(){try{const r=await api('/cash/deposits');if(alive)setData(r);}catch(e){if(alive)setMsg(e.message);}}load();const timer=setInterval(()=>{if(!document.hidden)load();},15000);return()=>{alive=false;clearInterval(timer);};},[rev]);
  const pay=data?.payment;
  const attempt=useDepositAttempt();
  async function submit(e){e.preventDefault();try{const attemptId=await attempt.record(amount);await api('/cash/deposits',{amount:Number(amount),utr,payee:pay.alias,...(attemptId?{attemptId}:{})});attempt.reset();setUtr('');refresh(n=>n+1);setMsg('Request submitted.');}catch(err){setMsg(err.message);}}
  return <section><h3>Deposit</h3><p className="sp-note">Your selected amount is saved as a deposit attempt for payment support. This does not confirm receipt of money.</p>{pay?.enabled&&pay.alias&&<form onSubmit={submit}><label>Amount (₹)<input type="number" min="200" max="100000" required value={amount} onChange={e=>{setAmount(e.target.value);attempt.change(e.target.value);}} onBlur={()=>attempt.flush()}/></label>{pay.scannerImage&&<img width="160" alt="Merchant payment QR" src={pay.scannerImage}/>}<p>{pay.holder} · {pay.alias}</p>{['PhonePe','GPay'].map(x=><button key={x} type="button" onClick={()=>{attempt.record(amount);launchUpiApp(x==='PhonePe'?'phonepe':'gpay',pay,amount,setMsg);}}>{x}</button>)}<label>12-digit UTR<input required inputMode="numeric" pattern="[0-9]{12}" value={utr} onChange={e=>setUtr(e.target.value)}/></label><button>Submit UTR</button></form>}<p role="status">{msg}</p><h4>Deposit history</h4>{data?.requests.map(r=><p key={r.id}>{rs(r.amount)} · {r.utr} · {r.state} · {r.reason} · Merchant / UPI · {[r.holder,r.alias].filter(Boolean).join(' · ')||'Not recorded'}</p>)}</section>;
}

export function DepositAttemptsDesk(){
  const [data,setData]=useState({rows:[]}),[query,setQuery]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true),[rev,refresh]=useState(0);
  useEffect(()=>{let live=true,working=false;async function load(){if(working)return;working=true;try{const d=await api('/admin/deposit-attempts');if(live){setData(d);setError('');}}catch(e){if(live)setError(e.message);}finally{working=false;if(live)setLoading(false);}}load();const t=setInterval(()=>{if(!document.hidden)load();},5000);return()=>{live=false;clearInterval(t);};},[rev]);
  const rows=data.rows.filter(r=>[r.playerId,r.playerName,r.amount,r.alias].some(v=>String(v??'').toLowerCase().includes(query.trim().toLowerCase())));
  return <><h2>Deposit Attempts</h2><p className="sp-note">Selected amounts only — no UTR submitted and no payment confirmed. Check bank records independently. Latest attempt per account is shown.</p><div className="sp-metrics"><div><small>Awaiting UTR</small><strong>{data.rows.length}</strong></div></div><div className="sp-actions"><input aria-label="Search deposit attempts" placeholder="Search name, ID, amount or UPI" value={query} onChange={e=>setQuery(e.target.value)}/><button onClick={()=>refresh(v=>v+1)}>Refresh</button></div><p role="status">{error|| (loading?'Loading…':data.truncated?'Showing a limited set of attempts.':'')}</p><div className="sp-table"><table><thead><tr><th>Customer</th><th>Selected amount</th><th>Merchant / UPI</th><th>Last updated (IST)</th><th>Status</th></tr></thead><tbody>{rows.map(r=><tr key={r.playerId}><td><strong>{r.playerName}</strong><small>{r.playerId}</small></td><td>{rs(r.amount)}</td><td>{[r.holder,r.alias].filter(Boolean).join(' · ')}</td><td>{new Date(r.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</td><td>Awaiting UTR · Unverified</td></tr>)}</tbody></table></div>{!loading&&!rows.length&&<p>No matching deposit attempts.</p>}</>;
}
