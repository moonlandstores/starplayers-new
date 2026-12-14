import React, {useEffect, useRef, useState} from 'react';
import './withdrawal-queue.css';
import {useDirectory} from './AdminDesk';
import {api,refreshGameWallet} from './practice';

const amountLabel = value => '₹' + Number(value).toLocaleString('en-IN');
const statusLabel = row => row.state === 'approved' && row.reference ? 'Sent successfully' :
  ({pending:'Pending', processing:'Pending · under review', rejected:'Rejected', approved:'Approved'}[row.state] || row.state);

export default function BankWithdrawal() {
  const [history, setHistory] = useState(null);
  const [message, setMessage] = useState('');
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const attempt = useRef(null);
  const walletVersion=useRef('');
  const locked = useRef(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let active = true, seq = 0;
    async function load() {
      const n = ++seq;
      try {
        const rows = await api('/cash/withdrawals');
        if (active && n === seq) { setHistory(rows); setLoadError(''); const version=rows.map(r=>r.id+r.state).join('|'); if(version!==walletVersion.current){ walletVersion.current=version; window.dispatchEvent(new Event('withdrawal:updated')); refreshGameWallet().catch(()=>{}); } }
      } catch (e) { if (active && n === seq) setLoadError(e.message); }
    }
    load();
    const interval = setInterval(() => { if (!document.hidden) load(); }, 8000);
    return () => { active = false; clearInterval(interval); };
  }, [revision]);
  async function submit(e) {
    e.preventDefault();
    if (locked.current) return;
    const form = e.currentTarget;
    const {confirm, ...fields} = Object.fromEntries(new FormData(form));
    if (confirm !== fields.accountNumber) { setMessage('Account numbers must match.'); return; }
    const body = {...fields,confirmAccountNumber:confirm, amount:Number(fields.amount), ifsc:fields.ifsc.trim().toUpperCase()};
    const key = JSON.stringify(body);
    if (attempt.current?.key !== key) attempt.current = {key, id:crypto.randomUUID()};
    locked.current = true; setBusy(true); setMessage('');
    try {
      await api('/cash/withdrawals', {...body, requestId:attempt.current.id});
      attempt.current = null; form.reset(); refresh(n => n+1);
      setMessage('Withdrawal submitted. See status below.');
    } catch (err) { setMessage(err.message); }
    finally { locked.current = false; setBusy(false); }
  }
  return <section className="sp-panel"><h2>Bank withdrawal</h2>
    <form onSubmit={submit}><fieldset disabled={busy}>
      <label>Amount (₹)<input required type="number" name="amount" min="1" max="100000" step="1"/></label>
      <label>Account holder name<input required name="accountHolder" minLength={2} maxLength={100}/></label>
      <label>Bank account number<input required name="accountNumber" inputMode="numeric" pattern="[0-9]{9,18}"/></label>
      <label>Confirm account number<input required name="confirm" inputMode="numeric" pattern="[0-9]{9,18}"/></label>
      <label>IFSC<input required name="ifsc" pattern="[a-zA-Z]{4}0[a-zA-Z0-9]{6}" maxLength={11}/></label>
      <button>{busy ? 'Submitting…' : 'Submit withdrawal'}</button>
    </fieldset></form><p role="status">{message}</p>
    <h3>Withdrawal history</h3>{loadError && <p role="alert">History could not be refreshed. {loadError} <button onClick={()=>refresh(n=>n+1)}>Retry</button></p>}
    {!loadError && (history===null ? <p>Loading history…</p> : history.length===0 && <p>No withdrawals yet.</p>)}
    {history?.map(row => <article key={row.id}><strong>{amountLabel(row.amount)} · {statusLabel(row)}</strong>
      <p>{new Date(row.at).toLocaleString()} {row.last4 && ' · A/c XXXX '+row.last4}</p>
      {row.reference && <p>Transfer reference · {row.reference}</p>}{row.reason && <p>Reason · {row.reason}</p>}</article>)}
  </section>;
}

function ReviewRow({row, reload, cash}) {
  const [details, setDetails] = useState(null);
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function act(decision) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      if (decision !== 'view') await api(cash||row.debitOnApproval||row.debitedAtSubmit?'/admin/cash-withdrawal':'/admin/withdrawal', {id:row.id, decision, reason, reference});
      if (decision === 'view' || decision === 'processing') {
        setDetails(await api('/admin/cash-withdrawal-bank/'+row.id));
      } else setDetails(null);
      await reload();
    } catch(e) { setError(e.message); } finally { setBusy(false); }
  }
  const open = ['pending','processing'].includes(row.state);
  return <article><strong>{amountLabel(row.amount)} · {statusLabel(row)}</strong>
    <p>Player {row.playerId} · {new Date(row.at).toLocaleString()}</p>
    {open && <fieldset disabled={busy}>
      {cash||row.debitOnApproval||row.debitedAtSubmit ? <button onClick={()=>act(row.state==='pending'?'processing':'view')}>{row.state==='pending'?'Claim request':'View bank details'}</button> : <button onClick={()=>act('approved')}>Approve old sample</button>}
      {details && row.state==='processing' && <section><p>{details.accountHolder} · {details.accountNumber} · {details.ifsc}</p>
        {!row.debitOnApproval && <label>Bank transfer reference (6–40 letters, numbers or hyphens)<input value={reference} onChange={e=>setReference(e.target.value)}/></label>}
        <button disabled={!row.debitOnApproval && !/^[a-z0-9-]{6,40}$/i.test(reference.trim())} onClick={()=>act('approved')}>{row.debitOnApproval?'Approve and deduct':'Mark as sent'}</button></section>}
      <label>Rejection reason<input value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <button disabled={!reason.trim()} onClick={()=>act('rejected')}>Reject</button>
    </fieldset>}
    {row.reference && <p>{row.reference}</p>}{row.reason && <p>{row.reason}</p>}
    {error && <p role="alert">{error}</p>}</article>;
}

export function WithdrawalReview({rows, reload, cash=true}) {
  const [query,search]=useState(''),[from,start]=useState(''),[to,end]=useState('');
  const [order,sort]=useState('new'),[filter,setFilter]=useState('pending'),[page,setPage]=useState(0),[revision,bump]=useState(0);
  const [selected,select]=useState(null);
  useEffect(()=>{setPage(0);select(null);},[query,from,to,order,filter]);
  const archive=useDirectory('withdrawals',revision), users=useDirectory('players',0);
  const names=new Map(users.items.map(p=>[p.id,p.name]));
  const merged=new Map(archive.items.map(r=>[r.id,r]));
  rows.forEach(r=>{const old=merged.get(r.id);if(!old||!old.reviewedAt||r.reviewedAt)merged.set(r.id,r);});
  const dateKey=ts=>new Date(ts).toLocaleDateString('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Kolkata'});
  const inRange=ts=>{const day=dateKey(ts);return (!from||day>=from)&&(!to||day<=to);};
  const totals=new Map();
  for(const r of merged.values()){
    if(r.state==='approved' && (r.debitedAtSubmit||r.reference) && inRange(r.reviewedAt||r.at))
      totals.set(r.playerId,(totals.get(r.playerId)||0)+r.amount);
  }
  const leaders=[...totals].sort((a,b)=>b[1]-a[1]);
  const matches=[...merged.values()].filter(r=>inRange(r.at)&&(filter==='all'||(filter==='pending'?['processing','pending'].includes(r.state):filter===r.state))&&
    [r.playerId,names.get(r.playerId),r.last4,r.reference,r.id].some(v=>String(v||'').toLowerCase().includes(query.trim().toLowerCase())))
    .sort((a,b)=>({new:b.at-a.at,old:a.at-b.at,high:b.amount-a.amount,low:a.amount-b.amount}[order]||b.at-a.at));
  async function update(){await reload();bump(n=>n+1);}
  const pages=Math.max(1,Math.ceil(matches.length/25));
  const current=Math.min(page,pages-1);
  const visible=matches.slice(current*25,current*25+25);
  return <section className="wq">
    <header><h2>Withdrawal requests</h2><span>{matches.length} matching</span></header>
    <nav aria-label="Withdrawal status">{Object.entries({pending:'Needs review',approved:'Approved',rejected:'Rejected',all:'All'}).map(([key,label])=>
      <button key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{label}</button>)}</nav>
    <div className="wq-tools">
      <label>Search requests<input type="search" placeholder="Name, ID, last 4 or reference" value={query} onChange={e=>search(e.target.value)}/></label>
      <label>From (IST)<input type="date" value={from} max={to||undefined} onChange={e=>start(e.target.value)}/></label>
      <label>To (IST)<input type="date" value={to} min={from||undefined} onChange={e=>end(e.target.value)}/></label>
      <label>Sort by<select value={order} onChange={e=>sort(e.target.value)}>{Object.entries({new:'Newest',old:'Oldest',high:'Highest amount',low:'Lowest amount'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    </div>
    {(archive.error||users.error)&&<p role="alert">{archive.error||users.error}</p>}
    {archive.loading&&<p>Loading request history…</p>}
    <div className="wq-list">{visible.map(row=><div key={row.id} className="wq-entry">
      <button className="wq-row" aria-expanded={selected===row.id} onClick={()=>select(selected===row.id?null:row.id)}>
        <span><strong>{names.get(row.playerId)||'Player'}</strong><small>ID {row.playerId}</small></span>
        <span><strong>{amountLabel(row.amount)}</strong><small>{row.last4?'A/c •••• '+row.last4:'—'}</small></span>
        <time>{new Date(row.at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'short',timeStyle:'short'})} IST</time>
        <span className={'wq-status '+row.state}>{row.state==='processing'?'In review':statusLabel(row)}</span>
        <span className="wq-open">{selected===row.id?'Close':'Details'}</span>
      </button>
      {selected===row.id&&<ReviewRow cash={cash} row={row} reload={update}/>}
    </div>)}</div>
    {!archive.loading&&!matches.length&&<p>No requests match these filters.</p>}
    <footer><button disabled={!current} onClick={()=>{select(null);setPage(current-1);}}>Previous</button>
      <span>Page {current+1} of {pages}</span><button disabled={current+1>=pages} onClick={()=>{select(null);setPage(current+1);}}>Next</button></footer>
    <details><summary>Highest withdrawals by customer</summary><p>Top 10 by total sent in the selected approval dates.</p>
      {leaders.length?<ol>{leaders.slice(0,10).map(([id,total])=><li key={id}>{names.get(id)||id} · {amountLabel(total)}</li>)}</ol>:<p>No completed transfers in this period.</p>}</details>
  </section>;
}
