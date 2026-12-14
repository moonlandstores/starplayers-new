import React,{useState,useEffect} from 'react';
import { Headphones, Volume2, Download, Gift, Trophy, UserRound, Wallet, ArrowDownToLine, ArrowUpFromLine, History, Ticket, Shield, LogOut, KeyRound, ChevronRight, Copy, Users, Star, X } from 'lucide-react';
import {api} from './practice.js';
import {paise} from './lobbyMoney.js';
import './compact-lobby.css';
export const gameName=(name,key)=>key==='snake'?'Saanp Seedhi':name;
export function GoldBrand(){return <strong className="sp-brand gold-brand sp-brand-classic sp-brand-v6">
  <svg className="sp-v6-ornament" viewBox="0 0 220 14" preserveAspectRatio="none" fill="none" aria-hidden="true">
    <g stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
      <path d="M0 7H91 M129 7H220 M110 2l5 5-5 5-5-5z M110 5l2 2-2 2-2-2z"/>
      <path d="M105 7c-5-8-12-4-9 0 2 4 6 2 7 0-3-3-7 1-10 0m22 0c5-8 12-4 9 0-2 4-6 2-7 0 3-3 7 1 10 0M100 3l-2-1m2 9-2 1m22-9 2-1m-2 9 2 1"/>
      <circle cx="93" cy="7" r="1.2" fill="currentColor"/><circle cx="127" cy="7" r="1.2" fill="currentColor"/>
    </g>
  </svg>
  <i className="sp-v6-star" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M12 2.2l2.9 6 6.6 1-4.8 4.7 1.1 6.6-5.8-3.1-5.8 3.1 1.1-6.6-4.8-4.7 6.6-1z" fill="#f4c45c" stroke="#fff3b6" strokeWidth="1.8" strokeLinejoin="round"/></svg></i>
  <span className="sp-brand-word">StarPlayers</span>
</strong>}
export function SupportButton({onClick}){return <button className="gold-support" onClick={onClick} aria-label="Live support"><Headphones size={19}/></button>}
let deferredInstall=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;window.dispatchEvent(new Event('sp-install-ready'));});
window.addEventListener('appinstalled',()=>{deferredInstall=null;window.dispatchEvent(new Event('sp-install-ready'));});
export function InstallButton(){const [help,setHelp]=useState(false),[installed,setInstalled]=useState(()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true);useEffect(()=>{const fn=()=>setInstalled(window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true);window.addEventListener('appinstalled',fn);return()=>window.removeEventListener('appinstalled',fn)},[]);if(installed)return null;return <><button className="gold-install" onClick={async()=>{if(deferredInstall){const p=deferredInstall;deferredInstall=null;try{await p.prompt();const result=await p.userChoice;if(result.outcome==='accepted')setInstalled(true);}catch{setHelp(true)}}else setHelp(true)}}><Download size={19}/> Add to Desktop</button>{help&&<div className="sp-auth-overlay" onClick={()=>setHelp(false)}><section className="sp-auth-prompt" role="dialog" aria-modal="true" aria-label="Install StarPlayers" onClick={e=>e.stopPropagation()}><button className="sp-prompt-close" onClick={()=>setHelp(false)} aria-label="Close">×</button><h2>Add StarPlayers to your home screen</h2><p>On iPhone: Safari → Share → Add to Home Screen → Add. On Android or desktop Chrome: browser menu → Install app / Add to home screen, when available.</p><p>Installation needs your confirmation.</p><button onClick={()=>setHelp(false)}>Close</button></section></div>}</>}
export function Announcement({onSupport}){
 const notices=['Welcome to StarPlayers','Need help with your account? Contact support.'];
 return <div className="gold-announcement sp-compact-notice"><Volume2 size={20} aria-hidden="true"/><div className="sp-notice-window"><span className="sp-notice-sr">{notices.join('. ')}</span><div className="sp-notice-track" aria-hidden="true">{[...notices,notices[0]].map((notice,i)=><span className="sp-notice-line" key={i}>{notice}</span>)}</div></div><button type="button" onClick={onSupport}>Details</button></div>
}
export const categories = [
 ['Popular','popular','ludo'],['Matka','lottery','matka'],['Slots','slots',null],['Sports','sports',null],['Casino','casino',null],['Rummy','rummy',null],['Fishing','fishing',null],['Original','original','chicken']
];
const upcoming = {sports:['Cricket','Football','Tennis','Basketball','Kabaddi','Badminton'],slots:['Classic Slots'],rummy:['Rummy'],fishing:['Fishing']};
const premiumPosters = Object.freeze({
  roulette: `${import.meta.env.BASE_URL}images/gold/game-posters-v27/roulette.webp`,
  ludo: `${import.meta.env.BASE_URL}images/gold/game-posters-v27/ludo.webp`,
  patang: `${import.meta.env.BASE_URL}images/gold/game-posters-v27/patang.webp`,
  aviator: `${import.meta.env.BASE_URL}images/gold/game-posters-v27/aviator.webp`,
  snake: `${import.meta.env.BASE_URL}images/gold/game-posters-v27/snake.webp`,
  matka: `${import.meta.env.BASE_URL}images/gold/game-posters-v27/matka.webp`,
  tictactoe: `${import.meta.env.BASE_URL}images/gold/game-posters-v27/tictactoe.webp`,
  chicken: `${import.meta.env.BASE_URL}images/gold/game-posters-v27/chicken.webp`,
});
const premiumHomeArtKeys = new Set(Object.keys(premiumPosters));
function PremiumGamePoster({src,name}) {
  const [failed,setFailed]=useState(false);
  if(failed) return <span className="sp-poster-fallback">{name}</span>;
  return <img src={src} width="480" height="600" alt={name} loading="lazy" decoding="async" onError={()=>setFailed(true)}/>;
}
function CategoryArt({id}){return <img src={id==='lottery'?`${import.meta.env.BASE_URL}images/gold/category-matka-v29.png`:'/images/gold/category-'+id+'.webp'} alt="" width="320" height="320" decoding="async"/>}
export function GameShortcuts({onPopular}){return <section className="gold-shortcuts gold-category-grid" aria-label="Game categories">{categories.map(([name,id,asset])=><button type="button" className="gold-shortcut" key={id} onClick={()=>onPopular(id)}><CategoryArt id={id} asset={asset}/><strong>{name}</strong>{upcoming[id]&&<small>Coming soon</small>}</button>)}</section>}
export function GameGallery({games,play,available,warm,onBack,category='popular',onCategory}){
 const [query,setQuery]=useState(''),[coming,setComing]=useState(null);
 const selected=categories.find(c=>c[1]===category)||categories[0];
 const list=onBack?(category==='lottery'?games.filter(g=>g[2]==='matka'):category==='casino'?games.filter(g=>g[2]==='roulette'):upcoming[category]?[]:games.filter(g=>g[2]!=='roulette')):games;
 const visible=list.filter(([name,route,key])=>gameName(name,key).toLowerCase().includes(query.trim().toLowerCase()));
 const future=onBack?(upcoming[category]||[]).filter(n=>n.toLowerCase().includes(query.trim().toLowerCase())):[];
 useEffect(()=>{setQuery('');setComing(null)},[category]);
 useEffect(()=>{if(!coming)return;const fn=e=>{if(e.key==='Escape')setComing(null)};window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn)},[coming]);
 return <section className="gold-gallery">{onBack?<><div className="gold-gallery-header"><button type="button" onClick={onBack} aria-label="Back to home">‹ Back</button><h2 className="gold-section-title">{selected[0]} games</h2></div><nav className="gold-category-tabs" aria-label="Browse categories">{categories.map(([name,id,asset])=><button key={id} type="button" aria-pressed={id===category} onClick={()=>onCategory?.(id)}><CategoryArt id={id} asset={asset}/><span>{name}</span></button>)}</nav><input className="gold-game-search" aria-label="Search games" placeholder="Search games…" value={query} onChange={e=>setQuery(e.target.value)}/></>:<h2 className="gold-section-title">Our games</h2>}
 <div className={"gold-portrait-grid"+(onBack&&category==='sports'?' gold-sports-grid':'')}>{visible.map(([name,route,key])=>{const premiumArt=premiumHomeArtKeys.has(key);return <button type="button" key={key} className={'gold-portrait gold-portrait-'+key+(premiumArt?' gold-portrait-premium':'')} onClick={()=>play(route,key)} onPointerDown={()=>warm?.(key)} onPointerEnter={()=>warm?.(key)} onFocus={()=>warm?.(key)} aria-label={gameName(name,key)}>{premiumArt?<PremiumGamePoster key={premiumPosters[key]} src={premiumPosters[key]} name={gameName(name,key)}/>:<img src={'/images/gold/'+key+'.png'} width="256" height="256" alt="" loading="lazy" decoding="async"/>}{!premiumArt&&<span>{gameName(name,key)}</span>}{available&&!available(key)&&<small>Unavailable / locked</small>}</button>})}{future.map(name=><button type="button" className="gold-portrait gold-upcoming" key={name} onClick={()=>setComing(name)} aria-label={name+' — Coming soon'}><img src={'/images/gold/'+(category==='sports'?'sport-'+upcoming.sports.indexOf(name):'category-'+category)+'.svg'} alt="" loading="lazy" decoding="async"/><span>{name}</span><small>Coming soon</small></button>)}</div>
 {!visible.length&&!future.length&&<p className="gold-empty">No matching games.</p>}{coming&&<div className="sp-auth-overlay" onClick={()=>setComing(null)}><section className="sp-auth-prompt" role="dialog" aria-modal="true" aria-label="Coming soon" onClick={e=>e.stopPropagation()}><button className="sp-prompt-close" onClick={()=>setComing(null)} aria-label="Close">×</button><h2>Coming Soon</h2><p>{coming} is not available yet.</p><button onClick={()=>setComing(null)}>OK</button></section></div>}</section>
}
export function ReferBanner({onClick}){return <button className="gold-refer-banner" onClick={onClick}><Gift size={42}/><span><strong>Invite friends</strong><small>View referral details and your invite link</small></span><ChevronRight size={20}/></button>}
function RankAvatar(){return <span className="sp-rank-avatar sp-rank-neutral" aria-hidden="true"><UserRound size={26}/></span>}
function TopFive(){
 const [board,setBoard]=useState(null),[failed,setFailed]=useState(false);
 useEffect(()=>{let active=true,busy=false;const controller=new AbortController();async function load(){if(busy)return;busy=true;try{const next=await api('/lobby/top-earnings',undefined,{signal:controller.signal});if(active){setBoard(next);setFailed(false)}}catch{if(active){setBoard(null);setFailed(true)}}finally{busy=false}}load();const timer=setInterval(load,30000);return()=>{active=false;controller.abort();clearInterval(timer)}},[]);
 const rows=Array.isArray(board?.rows)?board.rows.slice(0,5):[];
 const byRank=new Map(rows.map(r=>[r.rank,r]));
 return <div className="gold-top-five"><p className="sp-ranking-note">Today's settled net earnings · IST · anonymous members</p><div className="gold-podium sp-live-podium">{[2,1,3].map(rank=>{const r=byRank.get(rank);return <div key={rank} className={'sp-live-rank rank-'+rank}><span className="sp-rank-crown" aria-hidden="true">♛</span><RankAvatar/><b>#{rank} {r?r.member:'—'}</b><small className="sp-ranking-amount">{r?paise(r.netPaise):'—'}</small></div>})}</div>{[4,5].map(rank=>{const r=byRank.get(rank);return <div key={rank} className="gold-activity-row sp-ranking-row"><span className="sp-rank-number">{rank}</span><RankAvatar/><span>{r?r.member:'—'}</span><b>{r?paise(r.netPaise):'—'}</b></div>})}{!rows.length&&<p className="sp-ranking-note" role="status">{failed?'Rankings temporarily unavailable.':board===null?'Loading rankings…':board.enabled===false?'Cash rankings are not enabled.':'No positive settled earnings today.'}</p>}</div>
}
export function ActivityPanels({player,cashMode=false}){
 const [history,setHistory]=useState(null);
 useEffect(()=>{setHistory(null);if(!player)return;let live=true,busy=false;const controller=new AbortController();async function load(){if(busy)return;busy=true;try{const r=await api(cashMode?'/cash/history':'/practice/history',undefined,{signal:controller.signal});if(live)setHistory(Array.isArray(r)?r:[])}catch{if(live)setHistory([])}finally{busy=false}}load();const timer=setInterval(load,30000);return()=>{live=false;controller.abort();clearInterval(timer)}},[player?._id,cashMode]);
 const label=r=>String((cashMode?r.kind:r.type)||'Credit').replaceAll('_',' ');
 return <section className="gold-activity"><h2 className="gold-section-title">Recent activity</h2>{player&&!cashMode&&<p className="sp-ranking-note">Practice activity · Virtual ₹ (not withdrawable)</p>}{player&&history===null?<p>Loading your activity…</p>:player&&history?.length?<div className="gold-activity-list">{history.slice(0,5).map((r,i)=><div className="gold-activity-row" key={r.docId||i}><History size={24}/><span>{label(r)}</span><b>{cashMode?paise(r.deltaPaise):`₹ ${Number(r.amount??0).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})}`}</b></div>)}</div>:<p className="gold-empty">{player?'No recent account activity.':'Sign in to view your account activity.'}</p>}<h2 className="gold-section-title">Top earning</h2><TopFive/></section>
}
export function GoldProfile({player,balance,cashMode,go,admin,onAdmin,onLogout,onPassword,onSupport}){return <section className="gold-profile"><div className="gold-profile-top"><div className="gold-avatar"><UserRound size={35}/></div><div><h2>{player.name}</h2><span>UID · {player.username}</span><small>{player.email}</small></div></div><div className="gold-profile-wallet"><small>{cashMode?'Total balance':'Game credit balance'}</small><strong>{balance}</strong><button onClick={()=>go('wallet')}>Enter wallet</button></div><div className="gold-profile-actions">{[[ArrowDownToLine,'Deposit','deposit'],[ArrowUpFromLine,'Withdraw','withdrawal'],[Ticket,'Coupon','coupon'],[History,'History','deposit']].map(([Icon,label,tab])=><button key={label} onClick={()=>go('wallet',tab)}><Icon size={24}/>{label}</button>)}</div><div className="gold-profile-links">{[[Wallet,'Wallet & transaction history',()=>go('wallet')],[Gift,'Invite friends',()=>go('refer')],[Headphones,'Live support',onSupport],[KeyRound,'Change password',onPassword],...(admin?[[Shield,'Admin panel',onAdmin]]:[]),[LogOut,'Logout',onLogout]].map(([Icon,label,fn])=><button key={label} onClick={fn}><Icon size={21}/><span>{label}</span><ChevronRight size={18}/></button>)}</div></section>}
export function ReferHeading(){return <div className="gold-ref-heading"><Gift size={54}/><h2>Share StarPlayers</h2><p>Invite friends using your unique referral link.</p><div><Users size={20}/> Invite <ChevronRight size={15}/><Copy size={20}/> Share <ChevronRight size={15}/><Ticket size={20}/> View rewards</div></div>}

export function GoldWalletCard({title="Wallet",balance,children}){return <div className="sp-wallet-card"><div className="sp-wallet-card-head"><Wallet size={23}/><span>{title}</span></div><small>Available balance</small><strong>{balance}</strong>{children}</div>}
