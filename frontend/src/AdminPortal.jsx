import React,{useState,useEffect} from 'react';
import {useLocation} from 'react-router-dom';
import {AdminPanel} from './PracticePanel.jsx';
import {api} from './practice.js';
import './AdminPortal.css';
export default function AdminPortal(){
 const {pathname}=useLocation();
 const [role,setRole]=useState(null),[ready,setReady]=useState(false),[password,setPassword]=useState(''),[identifier,setIdentifier]=useState(''),[mode,setMode]=useState('owner'),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[visible,setVisible]=useState(false);
 useEffect(()=>{let live=true;api('/admin/session').then(r=>{if(live)setRole(r.role);}).catch(e=>{if(live&&![401,403].includes(e.status))setMessage(e.message);}).finally(()=>{if(live)setReady(true);});return()=>{live=false;};},[]);
 const valid=mode==='owner'?/^\d{12}$/.test(password):!!identifier.trim()&&password.length>0&&password.length<=128;
 function switchMode(v){setMode(v);setPassword('');setMessage('');setVisible(false);}
 async function login(e){e.preventDefault();if(busy||!valid)return;setBusy(true);setMessage('');try{const r=await api(mode==='owner'?'/admin/login':'/admin/staff-login',mode==='owner'?{password}:{identifier:identifier.trim(),password});setRole(r.role);}catch(e){setMessage(e.message);}finally{setPassword('');setVisible(false);setBusy(false);}}
 async function logout(){try{await api('/admin/logout',{});setRole(null);setPassword('');setMessage('Signed out.');}catch(e){setMessage(e.message);}}
 if(!ready)return <main className="owner-page"><p>Checking admin session…</p></main>;
 if(role)return <AdminPanel key={pathname} onLogout={logout} onUnauthorized={()=>{setRole(null);setMessage('Admin session expired. Sign in again.');}}/>;
 return <main className="owner-page"><section className="owner-card"><div className="owner-wordmark">StarPlayers</div><p className="owner-kicker">RESTRICTED ACCESS</p><h1>Admin Console</h1><div className="owner-modes"><button type="button" disabled={busy} aria-pressed={mode==='owner'} onClick={()=>switchMode('owner')}>Super Admin</button><button type="button" disabled={busy} aria-pressed={mode==='staff'} onClick={()=>switchMode('staff')}>Admin</button></div><p>{mode==='owner'?'Enter your 12-digit administrator password.':'Sign in using your delegated admin account.'}</p><form onSubmit={login}>{mode==='staff'&&<><label htmlFor="staff-id">Admin ID, email or mobile</label><input className="owner-identifier" id="staff-id" value={identifier} maxLength={254} onChange={e=>setIdentifier(e.target.value)} autoComplete="username" required/></>}<label htmlFor="owner-password">Admin password</label><div className="owner-input"><input key={mode} id="owner-password" type={visible?'text':'password'} inputMode={mode==='owner'?'numeric':undefined} pattern={mode==='owner'?'[0-9]{12}':undefined} maxLength={mode==='owner'?12:128} value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" required/><button type="button" onClick={()=>setVisible(v=>!v)} aria-label={visible?'Hide password':'Show password'}>{visible?'Hide':'Show'}</button></div><button className="owner-submit" disabled={busy||!valid}>{busy?'Signing in…':'Secure login'}</button></form><p role="status" className="owner-message">{message}</p><small>Authorized personnel only · Practice environment</small></section></main>;
}
