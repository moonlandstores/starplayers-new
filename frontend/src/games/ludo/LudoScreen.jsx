import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {HOP_MS,ludoSound} from './ludoSound';
import LudoBoard from './LudoBoard';
import { onlineBoardView } from './onlineBoardView.js';
import PlayerPanel from './PlayerPanel';
import './Ludo.css';

const COLORS = ['red', 'green', 'blue', 'yellow'];

export default function LudoScreen(props) {
  return <LudoScreenContent {...onlineBoardView(props)} />;
}

function LudoScreenContent({
  players = [], pawns = [], turn = 'blue', rollingColor = null,
  canRoll = false, canRollColor = null, onRoll, onPawnClick, movableIds = [],
  movingPawnId = null, winner = null, onExit, winAmount = null, matchEntryFee = null,
  animateMoves = false, status = '', modeLabel = 'Practice', turnDeadline = null, matchInfo = '',
}) {
  const started = useRef(false);
  useEffect(() => {
    if (!winner && !started.current) {
      started.current = true;
      ludoSound.start();
    }
  }, [winner]);
  const desktop = typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  useEffect(()=>{
    if (!desktop) return;
    for(let n=1;n<=6;n++){const image=new Image();image.src=`/images/LudoImages/dice-${n}.webp`;}
  },[desktop]);
  const byColor = Object.fromEntries(players.map(p => [p.color, p]));
  const names = Object.fromEntries(players.map(p => [p.color, String(p.name || 'Player').replace(/\s*\(CPU\)$/, '')]));
  const bots = players.filter(p=>p.computer || /\(CPU\)$/.test(p.name || '')).map(p=>names[p.color]);
  const [clock,setClock] = useState(Date.now());
  useEffect(()=>{
    setClock(Date.now());
    if (!turnDeadline || winner) return;
    const id=setInterval(()=>setClock(Date.now()),250);
    return ()=>clearInterval(id);
  },[turnDeadline,winner]);
  const seconds=turnDeadline && !winner ? Math.max(0, Math.min(15,Math.ceil((turnDeadline-clock+(desktop || (modeLabel === 'vs Bots' && !animateMoves) ? 0 : 999))/1000))) : null;
  const [networkRoll, setNetworkRoll] = useState(null);
  const rolling = rollingColor || networkRoll;
  const [faces, setFaces] = useState({});
  useEffect(() => {
    if (!rolling) return;
    const timer = setInterval(() => setFaces(old => ({
      ...old, [rolling]: 1 + Math.floor(Math.random() * 6),
    })), 80);
    return () => clearInterval(timer);
  }, [rolling]);

  const [frame,setFrame]=useState(null);
  const shown=useRef(pawns);
  const targetKey=pawns.map(p=>p.id+'='+p.pos).join(',');
  useLayoutEffect(()=>{
    if(!animateMoves){shown.current=pawns;return;}
    const origin=shown.current;
    const changed=pawns.filter((p,i)=>origin[i]?.id===p.id&&p.pos>origin[i].pos);
    if(changed.length!==1||origin.length!==pawns.length){
      shown.current=pawns;setFrame(null);return;
    }
    const pawn=changed[0], start=origin.find(p=>p.id===pawn.id).pos;
    if(pawn.pos-start>6){shown.current=pawns;setFrame(null);return;}
    let pos=start,timer;
    function hop(){
      pos++;
      const pieces=origin.map(p=>p.id===pawn.id?{...p,pos}:p);
      shown.current=pieces;
      setFrame({pieces,id:pawn.id});
      ludoSound.step();
      if(pos<pawn.pos)timer=setTimeout(hop,HOP_MS);
      else timer=setTimeout(()=>{
        if(pawns.some((p,i)=>p.pos<origin[i].pos))ludoSound.kill();
        shown.current=pawns;setFrame(null);
      },HOP_MS);
    }
    hop();
    return ()=>clearTimeout(timer);
  },[animateMoves,targetKey]);
  const rollSignature = players.map(p => p.color + ':' + p.diceValue).join(',') + '|' + status;
  const previousRoll = useRef({signature: rollSignature, turn});
  useEffect(() => {
    const previous = previousRoll.current;
    previousRoll.current = {signature: rollSignature, turn};
    if (!animateMoves || (previous.signature === rollSignature && (!desktop || previous.turn === turn)) || !/rolled|no legal|three sixes/i.test(status)) {
      setNetworkRoll(null);
      return;
    }
    setNetworkRoll(previous.turn);
    ludoSound.dice();
    const timer = setTimeout(() => setNetworkRoll(null), 320);
    return () => clearTimeout(timer);
  }, [animateMoves, rollSignature, turn, status, desktop]);
  // During a server-driven hop the next turn is already known. Keep the visual
  // highlight on the moving player until landing, without changing game rules.
  const visualTurn = desktop ? ((frame?.pieces || pawns).find(p=>p.id === (frame?.id || movingPawnId))?.color || rolling || turn) : turn;
  const renderPanel = color => byColor[color] ? (
    <div className={'ludo-panel-holder'+(rolling===color?' is-rolling':'')} key={color}>
      <PlayerPanel
        color={color} name={byColor[color].name}
        value={rolling === color ? (faces[color] || 1) : (byColor[color].diceValue || 1)}
        rolling={rolling === color}
        cue={turn === color && !winner ? (
          rolling === color ? 'Rolling' :
          frame || movingPawnId ? '' :
          movableIds.length ? 'Choose a pin' :
          /three sixes|no moves|no legal/i.test(status) ? 'Pass' :
          canRoll && canRollColor === color ? 'Roll' : ''
        ) : ''}
        active={visualTurn === color && !winner}
        canRoll={!frame && !movingPawnId && !rolling && turn === color && canRoll && canRollColor === color && !winner}
        onRoll={()=>{ludoSound.unlock();onRoll?.(color);}}
      />
    </div>
  ) : <span key={color} className="ludo-panel-holder is-empty" />;

  return (
    <main className="ludo-screen" style={{'--ludo-hop': HOP_MS + 'ms'}}>
      <div className="ludo-screen-stage">
        <div className="ludo-header-row">
          <button className="ludo-exit" type="button" onClick={onExit}>← Exit</button>
          {modeLabel && modeLabel !== 'vs Bots' ? <span className="ludo-header-pill">{modeLabel}</span> : null}
          {seconds != null && <span className={'ludo-header-pill ludo-timer'+(seconds<=5?' urgent':'')} aria-label="Turn time remaining">⏱ {seconds}s</span>}
          {winAmount != null && <span className="ludo-header-pill">🏆 ₹{winAmount}</span>}
          {matchEntryFee != null && Number.isFinite(Number(matchEntryFee)) && Number(matchEntryFee) >= 0 && <span className="ludo-header-pill ludo-match-price" aria-label="Match entry fee"><small>Match</small><strong>{Number(matchEntryFee) === 0 ? 'FREE' : '₹' + Number(matchEntryFee).toLocaleString('en-IN', {maximumFractionDigits: 2})}</strong></span>}
        </div>
        <div className="ludo-panel-row top-row">{COLORS.slice(0, 2).map(renderPanel)}</div>
        <div className="ludo-board-wrap">
          <LudoBoard
            pawns={frame?.pieces||pawns} names={names} turn={visualTurn} winner={winner}
            movingPawnId={frame?.id||movingPawnId} movableIds={frame || (desktop && rolling) ? [] : movableIds} onPawnClick={onPawnClick}
          />
        </div>
        <div className="ludo-panel-row bottom-row">{COLORS.slice(2).map(renderPanel)}</div>
        <div className="ludo-status" role="status" aria-live="polite">{status}</div>
        {matchInfo && <div className="ludo-match-info">{matchInfo}</div>}
      </div>
    </main>
  );
}
