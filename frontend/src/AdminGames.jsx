import {adminPage,adminGamePage} from './adminNavigation.js';
import React from 'react';
import TicTacToeAdmin from './TicTacToeAdmin.jsx';
import {Link} from 'react-router-dom';
import MatkaAdmin from './MatkaAdmin';
import ChickenRoadAdmin from './ChickenRoadAdmin.jsx';
import AdminReports from './AdminReports';
import {FlightFee} from './AdminDesk.jsx';
import GameFeeSettings from './GameFeeSettings';

const games=[
 {id:'roulette',name:'VOLT 37 Roulette',description:'Virtual practice only · fair random rounds'},
 {id:'tictactoe',name:'Tic Tac Toe',description:'Online and bot practice matches'},
 {id:'chicken',name:'Chicken Road',description:'Non-redeemable practice credits · 4 difficulty modes'},
 {id:'ludo',name:'Ludo',description:'Local and online friends games'},
 {id:'patang',name:'Patang Udaan',description:'Live kite flights'},
 {id:'aviator',name:'Aviator',description:'Practice flight rounds'},
 {id:'snake',name:'Snakes and Ladders',description:'Practice board games'},
 {id:'matka',name:'Matka',description:'Kalyan and Main Mumbai sample rounds'}
];
function Status({enabled}){return <span className={'sp-game-admin-status '+(enabled===true?'enabled':enabled===false?'paused':'')}>{enabled===true?'Enabled':enabled===false?'Paused':'Loading…'}</span>}
function Availability({game,availability,superAdmin,busy,onToggle}){const enabled=availability?.[game.id];return <div className="sp-game-admin-controls"><Status enabled={enabled}/>{superAdmin&&<button type="button" className="sp-game-admin-toggle" disabled={busy||typeof enabled!=='boolean'} onClick={()=>onToggle(game.id,!enabled)}>{enabled?'Turn OFF':'Turn ON'}</button>}</div>}
export default function AdminGames({selected,availability,superAdmin,busy,localReports,onToggle}){
 const visibleGames=games.filter(g=>g.id!=='tictactoe'||superAdmin);
 const active=visibleGames.find(g=>g.id===selected);
 if(active?.id==='tictactoe')return <div className="sp-game-admin"><div className="sp-game-admin-heading"><Link to={adminPage('games')}>← All games</Link><h2>Tic Tac Toe</h2></div><TicTacToeAdmin/></div>;
 if(active)return <div className="sp-game-admin"><div className="sp-game-admin-heading"><Link to={adminPage('games')}>← All games</Link><h2>{active.name}</h2></div><div className="sp-game-admin-detail"><img src={active.id==='roulette'?'/images/gold/game-posters-v27/roulette.webp':active.id==='tictactoe'?'/images/lobby-tictactoe.svg':'/images/lobby-'+active.id+'.webp'} alt=""/><div><strong>{active.name}</strong><p className="sp-note">{active.description}</p><Availability game={active} availability={availability} superAdmin={superAdmin} busy={busy} onToggle={onToggle}/></div></div>{['aviator','patang','matka'].includes(active.id)&&<FlightFee key={active.id} game={active.id} superAdmin={superAdmin}/>}{active.id==='matka'&&<MatkaAdmin/>}{active.id==='chicken'&&<ChickenRoadAdmin superAdmin={superAdmin}/>}{['ludo','snake'].includes(active.id)&&<GameFeeSettings key={active.id} game={active.id} superAdmin={superAdmin}/>}{['chicken','roulette'].includes(active.id)?null:localReports?<AdminReports key={active.id} kind="performance" initialGame={active.id}/>:<p className="sp-note">Game activity reports are available in local practice mode.</p>}</div>;
 return <div className="sp-game-admin"><h2>Games</h2><p className="sp-note">Manage free practice games. {superAdmin?'Enable or pause games, open reports and manage Matka sample results.':'View game availability and reports, and manage Matka sample results.'}</p><div className="sp-game-admin-grid">{visibleGames.map(game=><article className="sp-game-admin-card" key={game.id}><img src={game.id==='roulette'?'/images/gold/game-posters-v27/roulette.webp':game.id==='tictactoe'?'/images/lobby-tictactoe.svg':'/images/lobby-'+game.id+'.webp'} alt=""/><div className="sp-game-admin-body"><h3>{game.name}</h3>{game.id==='tictactoe'?<p className="sp-note">Bot and match settings</p>:<Availability game={game} availability={availability} superAdmin={superAdmin} busy={busy} onToggle={onToggle}/>}<Link to={adminGamePage(game.id)}>Manage game →</Link></div></article>)}</div></div>;
}
