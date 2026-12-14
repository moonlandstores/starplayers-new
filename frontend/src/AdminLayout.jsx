import React, {useState} from 'react';
import {Link} from 'react-router-dom';
import {ADMIN_ROOT, adminPage} from './adminNavigation';
import './admin-layout.css';

const groups = [
  ['Workspace', ['overview', 'deposit attempts', 'deposits', 'withdrawals', 'players', 'support']],
  ['Operations', ['games', 'banners', 'performance', 'manual', 'bulk', 'rewards']],
  ['Administration', ['settings', 'payment', 'events', 'audit', 'test reset']]
];

export default function AdminLayout({tabs, labels, tab, title, role, pending={}, pendingPartial={}, liveState={}, onLogout, onRefresh, busy, message, children}) {
  const [expanded, setExpanded] = useState(false);
  const notifications = Object.keys(pending);
  const degraded = Boolean(liveState.error || notifications.some(k=>pending[k]==null||pendingPartial?.[k]));
  const liveLabel = degraded?'Counts may be incomplete':liveState.at?'Live · Auto-sync 5s':'Connecting…';
  return <main className="sp-admin admin-workspace">
    <header className="aw-bar">
      <Link to={ADMIN_ROOT} className="aw-brand">StarPlayers <small>{role}</small></Link>
      <div className="aw-controls"><span className={'aw-live'+(degraded?' aw-live-stale':'')} role="status"><i aria-hidden="true"/>{liveLabel}</span><Link to="/">Lobby</Link><button disabled={busy} onClick={onRefresh}>Refresh</button>
        <button onClick={onLogout}>Logout</button><button className="aw-menu" aria-expanded={expanded} aria-controls="admin-sections" onClick={()=>setExpanded(!expanded)}>☰ Menu</button></div>
    </header>
    <div className="aw-grid">
      <nav id="admin-sections" aria-label="Admin pages" className={'aw-nav'+(expanded?' expanded':'')}>
        {groups.map(([name,items])=>{
          const allowed=items.filter(id=>tabs.includes(id));
          return allowed.length>0 && <section key={name}><h2>{name}</h2>{allowed.map(id=>
            <Link key={id} to={id==='overview'?ADMIN_ROOT:adminPage(id)} aria-current={tab===id?'page':undefined}
              onClick={()=>setExpanded(false)}><span className="aw-nav-label">{labels[id]}</span>{(pending[id]>0||pendingPartial?.[id]||notifications.includes(id)&&pending[id]==null)&&<b className="aw-count" aria-label={pending[id]==null?'Count unavailable':`${pending[id]}${pendingPartial?.[id]?' or more':''} requiring attention`}>{pending[id]==null?'—':pending[id]+(pendingPartial?.[id]?'+':'')}</b>}</Link>)}</section>;
        })}
      </nav>
      <div className="aw-content"><h1>{title}</h1>{message&&<p role="status">{message}</p>}{children}</div>
    </div>
  </main>;
}
