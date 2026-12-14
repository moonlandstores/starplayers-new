import {api,refreshGameWallet} from '../../practice.js';
import {readBoardCashPaise} from '../Saanp-Seedhi/snakeWallet.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { lobbyStatus, socketCommand } from './playOnline.js';
import { seatLabel, computerDisclosure } from './playWithBots.js';
import LudoScreen from '../ludo/LudoScreen.jsx';
import { legalPawns } from '../ludo/ludoEngine.js';
import { snakeSound } from '../Saanp-Seedhi/snakeSound.js';
import './BoardLive.css';

const EMPTY_STATE = { online: 0, friends: [], invites: [], room: null };

export default function BoardLive({ game, count, size = 100, mode, onBack, SnakeBoard }) {
  const [state, setState] = useState(EMPTY_STATE);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [id, setId] = useState('');
  const [code, setCode] = useState('');
  const [target, setTarget] = useState('');
  const [snakeSoundOn, setSnakeSoundOn] = useState(true);

  const lock = useRef(false);
  const alive = useRef(true);
  const socketRef = useRef(null);
  const roomRef = useRef(null);

  const r = state.room;

  const needsCountdown = Boolean(
    r &&
      ((r.stage === 'waiting' && r.mode === 'online' && r.deadline) ||
        (r.stage === 'playing' && game !== 'ludo' && r.game?.turnDeadline))
  );

  useEffect(() => {
    alive.current = true;
    let stopped = false;
    let timer;

    const socket = io({
      withCredentials: true,
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
    });
    socketRef.current = socket;

    async function refreshLobby() {
      try {
        const s = await lobbyStatus(game);
        if (!stopped && alive.current) { roomRef.current = s.room; setState(s); }
      } catch (e) {
        if (!stopped && alive.current && !socket.connected) {
          setConnected(false);
          setError(e.message);
        }
      } finally {
        if (!stopped) {
          timer = setTimeout(refreshLobby, socket.connected ? 12000 : 3500);
        }
      }
    }

    socket.on('connect', () => {
      if (stopped || !alive.current) return;
      socket.emit('board:watch', { game }, (result) => {
        if (!result?.ok) {
          setConnected(false);
          setError(result?.message || 'Could not join the live game.');
        } else {
          setConnected(true);
          setError('');
        }
      });
      refreshLobby();
    });

    socket.on('connect_error', (err) => {
      if (stopped || !alive.current) return;
      setConnected(false);
      setError(
        err.message === 'Login required'
          ? 'Sign in to play online.'
          : 'Live connection interrupted. Reconnecting…'
      );
    });

    socket.on('disconnect', () => {
      if (!stopped && alive.current) setConnected(false);
    });

    socket.on('board:state', (update) => {
      if (stopped || !alive.current || update?.game !== game) return;
      const before = roomRef.current;
      const after = update.room;
      roomRef.current = after;
      if (game === 'snake' && after?.game) {
        const oldGame = before?.game;
        if (after.game.rolledDice != null && oldGame?.rolledDice !== after.game.rolledDice) snakeSound.roll();
        const activeId = after.game.players?.[after.game.currentIndex]?.id;
        const oldPosition = oldGame?.players?.find((p) => p.id === activeId)?.pos;
        const newPosition = after.game.players?.find((p) => p.id === activeId)?.pos;
        if (Number.isFinite(oldPosition) && Number.isFinite(newPosition) && oldPosition !== newPosition) snakeSound.step();
        if (after.game.moveEffect && JSON.stringify(after.game.moveEffect) !== JSON.stringify(oldGame?.moveEffect)) {
          snakeSound[after.game.moveEffect.kind === 'blocked' ? 'shield' : after.game.moveEffect.kind === 'ladder' ? 'ladder' : 'snake']();
        }
        if (after.game.phase === 'finished' && oldGame?.phase !== 'finished') snakeSound.win();
      }
      setState((old) => ({
        ...old,
        online: update.online ?? old.online,
        room: update.room,
      }));
      setConnected(true);
    });

    refreshLobby();

    return () => {
      stopped = true;
      alive.current = false;
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [game]);

  useEffect(() => {
    if (game !== 'snake') return undefined;
    snakeSound.setEnabled(snakeSoundOn);
    return () => snakeSound.setEnabled(true);
  }, [game, snakeSoundOn]);

  useEffect(() => {
    if (!needsCountdown) return;
    setNow(Date.now());
    const clock = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(clock);
  }, [needsCountdown]);

  const command = useCallback(
    (actionName, body = {}) => socketCommand(socketRef.current, game, actionName, body),
    [game]
  );

  const run = useCallback(async (fn, msg) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await fn();
      if (!alive.current) return;
      setState((s) => ({
        ...s,
        ...(result?.room !== undefined ? { room: result.room } : {}),
        ...(typeof result?.online === 'number' ? { online: result.online } : {}),
        ...(Array.isArray(result?.friends) ? { friends: result.friends } : {}),
        ...(Array.isArray(result?.invites) ? { invites: result.invites } : {}),
      }));
      if (result?.room !== undefined) roomRef.current = result.room;
      setConnected(true);
      if (msg) setNotice(msg);
    } catch (e) {
      if (alive.current) setError(e.message);
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }, []);

  const action = useCallback(
    (a, b) => run(() => command(a, { code: roomRef.current?.code, revision: roomRef.current?.revision, ...b })),
    [command, run]
  );

  const start = useCallback(
    () => run(() => command('create', { mode: mode === 'online' ? 'online' : 'friends', count, size })),
    [command, count, mode, run, size]
  );

  const leave = useCallback(() => {
    const currentRoom = roomRef.current;
    if (!currentRoom) {
      onBack();
      return;
    }
    if (window.confirm('Leave this room?')) {
      run(() => command('leave', { code: currentRoom.code, revision: currentRoom.revision }));
    }
  }, [command, onBack, run]);

  const addFriend = useCallback(
    (friendTarget) => run(() => command('addFriend', { target: friendTarget }), 'Friend saved.'),
    [command, run]
  );

  const ludoPlayers = useMemo(() => {
    if (game !== 'ludo' || !r?.players) return [];
    return r.players.map((p) => ({ ...p, name: seatLabel(p) }));
  }, [game, r]);

  const myTurn = Boolean(
    connected &&
      !busy &&
      r?.stage === 'playing' &&
      (game === 'ludo'
        ? r.turn === r.meColor
        : r.game?.players?.[r.game.currentIndex]?.id === r.meColor)
  );

  const movableIds = useMemo(() => {
    if (game !== 'ludo' || !myTurn || r?.phase !== 'select') return [];
    return legalPawns(r.pawns, r.meColor, r.dice).map((p) => p.id);
  }, [game, myTurn, r]);

  const shared = (
    <>
      <p className="bl-status" role="status">
        {connected ? '● Connected' : '○ Reconnecting'} · {state.online} in this game lobby · Free virtual play
      </p>
      {error && (
        <p className="bl-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </>
  );

  const roster = r && (
    <div className="bl-roster">
      {r.players.map((p) => (
        <div key={p.color}>
          <i style={{ background: p.color }} />
          <b>
            {seatLabel(p)}
            {p.color === r.meColor ? ' · You' : ''}
            {game === 'snake' ? ` · ${String(p.color).toUpperCase()}` : ''}
          </b>
          {p.computer ? (
            <small>Computer-controlled</small>
          ) : p.id && p.color !== r.meColor ? (
            <button disabled={busy} onClick={() => addFriend(p.id)}>
              + Friend
            </button>
          ) : (
            <small>Human</small>
          )}
        </div>
      ))}
    </div>
  );

  const friendsSection = (
    <section className="bl-friends">
      <h3>Online friends</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          addFriend(id);
        }}
      >
        <input
          aria-label="Player ID"
          value={id}
          onChange={(e) => setId(e.target.value)}
          placeholder="7-digit Player ID"
          maxLength={7}
          inputMode="numeric"
        />
        <button disabled={busy || !/^\d{7}$/.test(id)}>Add</button>
      </form>
      {!state.friends.length && <p>No saved friends yet.</p>}
      {state.friends.map((p) => (
        <div className="bl-friend" key={p.id}>
          <span>
            {p.name}
            <small>
              {p.id} · {p.status}
            </small>
          </span>
          {r?.mode === 'friends' && r.stage === 'waiting' && (
            <button
              disabled={busy || p.status !== 'Available'}
              onClick={() => run(() => command('invite', { target: p.id }), 'Invitation sent.')}
            >
              Invite
            </button>
          )}
        </div>
      ))}
      {!r &&
        state.invites.map((inv) => (
          <div className="bl-friend" key={inv.id}>
            <span>{inv.name} invited you</span>
            <button disabled={busy} onClick={() => run(() => command('accept', { inviteId: inv.id }))}>
              Accept
            </button>
          </div>
        ))}
    </section>
  );

  if (r && r.gameType !== game) {
    return (
      <div className="bl-wrap">
        <section className="bl-card">
          <h2>Another game is active</h2>
          {shared}
          <p>
            Resume it from the {r.gameType === 'ludo' ? 'Ludo' : 'Snakes and Ladders'} lobby, or leave that room.
          </p>
          <button disabled={busy} onClick={leave}>
            Leave room
          </button>
          <button onClick={onBack}>Back</button>
        </section>
      </div>
    );
  }

  if (!r || r.stage === 'waiting' || r.stage === 'cancelled') {
    return (
      <div className="bl-wrap">
        <section className="bl-card">
          <h1>
            {game === 'ludo' ? 'Ludo' : 'Snakes and Ladders'} · {mode === 'online' ? 'Play Online' : 'Online Friends'}
          </h1>
          {shared}
          {!r ? (
            <>
              <p>
                {count} players{game === 'snake' ? ` · ${size} tiles` : ''} ·{' '}
                {mode === 'online' ? computerDisclosure : 'Private rooms with real friends only.'}
              </p>
              <button className="bl-primary" disabled={busy || !connected} onClick={start}>
                {mode === 'online' ? 'Find players' : 'Create private room'}
              </button>
              {mode === 'friends' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(() => command('join', { code }));
                  }}
                >
                  <input
                    aria-label="Room code"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    maxLength={12}
                    placeholder="Room code"
                  />
                  <button disabled={busy || code.length !== 12}>Join</button>
                </form>
              )}
              {friendsSection}
              <button onClick={onBack}>Back to game</button>
            </>
          ) : (
            <>
              <h2>
                {r.stage === 'cancelled'
                  ? 'Room closed'
                  : r.mode === 'online'
                    ? `Searching · ${Math.max(0, Math.ceil((r.deadline - now) / 1000))}s`
                    : 'Waiting for friends'}
              </h2>
              <p>
                {r.players.length}/{r.count} seats filled
              </p>
              {roster}
              {r.mode === 'friends' && (
                <>
                  <div className="bl-code">{r.code}</div>
                  <button
                    onClick={() =>
                      navigator.clipboard
                        ?.writeText(r.code)
                        .then(() => setNotice('Room code copied.'))
                        .catch(() => setNotice('Copy the code manually.'))
                    }
                  >
                    Copy room code
                  </button>
                  {friendsSection}
                </>
              )}
              <button disabled={busy} onClick={leave}>
                Leave room
              </button>
            </>
          )}
        </section>
      </div>
    );
  }

  const done = r.stage === 'finished';
  const winner =
    game === 'ludo'
      ? r.players.find((p) => p.color === r.winner)?.name
      : r.game.players
          .filter((p) => r.game.winnerIds.includes(p.id))
          .map((p) => p.name)
          .join(', ');

  if(game==='ludo' && !done) return <LudoScreen perspectiveColor={r.mode === 'online' ? r.meColor : null} animateMoves players={ludoPlayers} pawns={r.pawns} turn={r.turn}
    canRoll={myTurn&&r.phase==='roll'} canRollColor={r.meColor} onRoll={()=>action('roll')}
    onPawnClick={p=>action('move',{pawnId:p.id})} movableIds={movableIds} winner={r.winner}
    onExit={leave} matchEntryFee={0} modeLabel={r.mode==='friends'?'Online Friends':'Live Online'} turnDeadline={r.turnDeadline} status={r.status}/>;
  return (
    <div className="bl-match">
      <section className="bl-card bl-match-head">
        {shared}
        {roster}
        <button disabled={busy} onClick={leave}>
          Leave match
        </button>
      </section>
      {game === 'ludo' ? (
        <LudoScreen animateMoves
          perspectiveColor={r.mode === 'online' ? r.meColor : null}
          players={ludoPlayers}
          pawns={r.pawns}
          turn={r.turn}
          canRoll={myTurn && r.phase === 'roll'}
          canRollColor={r.meColor}
          onRoll={() => action('roll')}
          onPawnClick={(p) => action('move', { pawnId: p.id })}
          movableIds={movableIds}
          winner={r.winner}
          onExit={leave}
          matchEntryFee={0}
          modeLabel="Free Online"
          status={r.status}
        />
      ) : (
        <section className="bl-card bl-snake">
          <div className="bl-snake-head"><h2>{r.status}</h2><button type="button" onClick={() => { const next = !snakeSoundOn; setSnakeSoundOn(next); snakeSound.setEnabled(next); }}>{snakeSoundOn ? '🔊 Sound on' : '🔇 Sound off'}</button></div>
          <p>
            Dice: {r.game.lastDice || '—'} · {Math.max(0, Math.ceil((r.game.turnDeadline - now) / 1000))}s · Turn:{' '}
            {r.game.players[r.game.currentIndex].name}
          </p>
          <div className="snk-board-frame">
            <SnakeBoard
              game={r.game}
              onTileClick={(tile) => {
                if (myTurn && target === 'drop') {
                  action('card', { card: 'drop', target: tile });
                  setTarget('');
                }
              }}
              selectTarget={myTurn && target === 'drop' ? 'drop' : null}
            />
          </div>
          <button
            className="bl-primary"
            disabled={!myTurn || r.game.phase !== 'ready'}
            onClick={() => {
              setTarget('');
              snakeSound.unlock();
              action('roll');
            }}
          >
            {r.game.phase === 'moving' || r.game.phase === 'resolving' ? 'Moving…' : 'Roll dice'}
          </button>
          {myTurn && (
            <div className="bl-actions">
              <button onClick={() => action('card', { card: 'shield' })}>Shield</button>
              <button onClick={() => setTarget(target === 'swap' ? '' : 'swap')}>Swap</button>
              <button onClick={() => setTarget(target === 'drop' ? '' : 'drop')}>Trap</button>
              {target === 'swap' &&
                r.game.players
                  .filter((p) => p.id !== r.meColor)
                  .map((p) => (
                    <button
                      key={p.id}
                      onClick={() => {
                        action('card', { card: 'swap', target: p.id });
                        setTarget('');
                      }}
                    >
                      {p.name}
                    </button>
                  ))}
            </div>
          )}
        </section>
      )}
      {done && (
        <section className="bl-card bl-result">
          <h2>{winner ? `Match finished · ${winner}` : 'Match finished'}</h2>
          <p>Free match · No wallet settlement.</p>
          <button className="bl-primary" disabled={busy} onClick={() => action('rematch')}>
            Rematch ({r.rematchVotes}/{r.humans} human votes)
          </button>
          <p>All human players must agree. Same computer seats retained.</p>
          {roster}
          <button disabled={busy} onClick={leave}>
            Leave room
          </button>
        </section>
      )}
    </div>
  );
}
export function BoardGameEntry({game,onExit,SnakeBoard,children}) {
  const [mode,setMode]=useState('loading');
  const [attempt,retry]=useState(0);
  const [practice,setPractice]=useState(false);
  useEffect(()=>{
    let active=true;
    api('/health').then(info=>{
      if(typeof info.realMoney!=='boolean')throw Error('Invalid game status');
      if(active)setMode(info.realMoney?'cash':'practice');
    }).catch(()=>{if(active)setMode('error');});
    return ()=>{active=false;};
  },[attempt]);
  if(mode==='practice'||practice)return children;
  if(mode==='cash')return <CashBoard game={game} onBack={onExit} SnakeBoard={SnakeBoard} onPractice={()=>setPractice(true)}/>;
  return <section className="bl-card" role="status">{mode==='error'
    ? <><p>Game connection unavailable.</p><button onClick={()=>{setMode('loading');retry(n=>n+1);}}>Retry</button></>
    : 'Connecting to game…'}</section>;
}

const rupees=paise=>'₹'+(paise/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const closed=r=>r && ['finished','cancelled'].includes(r.stage);

export function CashBoard({game,onBack,SnakeBoard,onPractice,setup}) {
  const [room,setRoom]=useState(null),[ready,setReady]=useState(false);
  const [dismissed,setDismissed]=useState(null),[mode,setMode]=useState(setup?.mode||'online');
  const [count,setCount]=useState(setup?.count||2),[size,setSize]=useState(100);
  const [entry,setEntry]=useState(String(setup?.entry??100)),[code,setCode]=useState(setup?.code||'');
  const [rates,setRates]=useState(null),[balance,setBalance]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[card,setCard]=useState('');
  const base=setup?'/play/board':'/cash/board';
  const [acceptedRoomCode,setAcceptedRoomCode]=useState(null);
  const [discardPrompt,setDiscardPrompt]=useState(false);
  const [onlineNewPrompt,setOnlineNewPrompt]=useState(null);
  const [savePrompt,setSavePrompt]=useState(false);
  const [exitRoomCode,setExitRoomCode]=useState(null);
  const firstRead=useRef(true);
  const playSocket=useRef(null), socketReady=useRef(false), latestRoom=useRef(null);
  const retiredRooms=useRef(new Set());
  const socketEpoch=useRef(0);
  const livePractice=Boolean(setup&&game==='ludo'&&setup.mode==='online');
  const acceptRoom=useCallback((next,initial=false)=>{
    const prev=latestRoom.current;
    if(next&&retiredRooms.current.has(next.code)){if(!prev)setReady(true);return;}
    if(next&&prev?.code===next.code&&prev.revision>next.revision)return;
    // An ack, broadcast and fallback poll can carry the same committed revision.
    if(livePractice&&next&&prev?.code===next.code&&prev.revision===next.revision&&prev.stage==='playing'){setReady(true);return;}
    if(initial&&setup&&firstRead.current&&closed(next))setDismissed(next.code);
    firstRead.current=false;latestRoom.current=next;setRoom(next);setReady(true);
  },[setup,livePractice]);
  const lock=useRef(false),version=useRef(0),alive=useRef(false),retry=useRef(null);
  const cashVersion=useRef(0);
  const refreshWallet=useCallback(async()=>{
    const n=++cashVersion.current;
    try{const value=setup?Math.round((await api('/game-wallet')).coins*100):await readBoardCashPaise();if(alive.current&&n===cashVersion.current)setBalance(value);}
    catch{if(alive.current&&n===cashVersion.current)setBalance(null);}
  },[setup]);
  useEffect(()=>{
    alive.current=true;
    let active=true,timer,watchTimer,polling=false,watchAttempt=0;
    const socket=setup&&game==='ludo'?io({withCredentials:true,transports:['websocket','polling'],reconnectionDelay:500,reconnectionDelayMax:4000}):null;
    playSocket.current=socket;
    function watch(){
      if(!active||!socket?.connected)return;
      clearTimeout(watchTimer);
      const attempt=++watchAttempt, epoch=socketEpoch.current, n=version.current;
      socket.timeout(5000).emit('play-board:watch',(err,result)=>{
        if(!active||attempt!==watchAttempt||!socket.connected)return;
        socketReady.current=!err&&Boolean(result?.ok);
        if(socketReady.current){
          if(!lock.current&&(!livePractice||(epoch===socketEpoch.current&&n===version.current))){socketEpoch.current++;acceptRoom(result.room,true);}
        }else if(livePractice&&(err||!result?.status||result.status>=500)){
          // A transient watch failure must not leave the match on HTTP forever.
          poll();watchTimer=setTimeout(watch,2500);
        }
      });
    }
    if(socket){
      socket.on('connect',watch);
      socket.on('disconnect',()=>{watchAttempt++;clearTimeout(watchTimer);socketReady.current=false;clearTimeout(timer);poll();});
      socket.on('play-board:state',result=>{
        if(active&&result?.room){socketEpoch.current++;acceptRoom(result.room);}
      });
    }
    async function poll(){
      if(!active||polling)return;
      clearTimeout(timer);polling=true;
      const n=version.current,epoch=socketEpoch.current;
      try{
        const result=await api(base+'/state');
        if(active&&!lock.current&&n===version.current&&(!livePractice||epoch===socketEpoch.current)){
          acceptRoom(result.room,true);
        }
      }catch(e){if(active&&n===version.current&&!socketReady.current)setReady(false);}
      polling=false;
      if(active)timer=setTimeout(poll,socketReady.current?12000:document.hidden?5000:game==='ludo'?800:1200);
    }
    async function config(){
      try{const data=await api('/game-fees');if(active)setRates(data.rates);}
      catch{if(active)setRates(null);}
    }
    poll();config();
    const feeTimer=setInterval(()=>{if(!document.hidden&&!(livePractice&&latestRoom.current?.stage==='playing')){config();refreshWallet();}},15000);
    window.addEventListener('focus',refreshWallet);
    return ()=>{active=false;alive.current=false;version.current++;clearTimeout(timer);clearTimeout(watchTimer);clearInterval(feeTimer);window.removeEventListener('focus',refreshWallet);socketReady.current=false;socket?.removeAllListeners();socket?.disconnect();if(playSocket.current===socket)playSocket.current=null;};
  },[game,refreshWallet,base,acceptRoom,setup,livePractice]);
  useEffect(()=>{refreshWallet();},[room?.code,room?.stage,refreshWallet]);
  const r=closed(room)&&(room.code===dismissed||room.gameType!==game)?null:room;
  const feePercent=r?.feePercent??rates?.[game]?.[count];
  const localPractice=Boolean(setup&&game==='ludo'&&r?.mode==='pass'&&r.isHost);
  const onlinePractice=Boolean(setup&&game==='ludo'&&r?.gameType==='ludo'&&r.mode==='online');
  const canForfeitFromBoard=Boolean(onlinePractice&&r.stage==='playing'&&r.players.length>=2);
  useEffect(()=>{setExitRoomCode(null);},[r?.code,r?.stage]);
  const onlineRestart=setup&&game==='ludo'&&mode==='online'&&r?.mode==='online'&&r.gameType==='ludo' ? (['waiting','confirming'].includes(r.stage)?'cancelOnline':r.stage==='playing'&&r.players.length>=2?'forfeitOnline':null):null;
  const stake=/^\d+(\.\d{1,2})?$/.test(entry)?Math.round(Number(entry)*100):0;
  const canEnter=ready&&!busy&&stake>0&&stake<=10000000&&Number.isInteger(feePercent)&&balance!==null&&balance>=stake*(mode==='pass'?count:1);
  async function send(action,fields={}){
    if(lock.current||!ready)return;
    lock.current=true;version.current++;setBusy(true);setError('');
    const before=latestRoom.current;
    const payload={game,action,...fields};
    const signature=JSON.stringify(payload);
    if(retry.current?.signature!==signature)retry.current={signature,requestId:crypto.randomUUID()};
    try{
      const request={...payload,requestId:retry.current.requestId};
      // Retry uncertain socket delivery using the same idempotency key over HTTP.
      const socket=playSocket.current;
      let result;
      if(socketReady.current&&socket?.connected){
        result=await new Promise((resolve,reject)=>{
          socket.timeout(5000).emit('play-board:command',request,(err,response)=>{
            if(err){resolve(null);return;}
            if(!response?.ok){reject(Object.assign(Error(response?.message||'Action failed'),{status:response?.status||400}));return;}
            resolve(response);
          });
        });
      }
      if(!result)result=await api(base+'/command',request);
      retry.current=null;
      if(alive.current){
        const restarting=['cancelOnline','forfeitOnline'].includes(action)&&(closed(result.room)||(action==='forfeitOnline'&&result.room&&!result.room.meColor));
        if(result.room && ['create','join','resumeLocal','searchOnline','switchOnline'].includes(action))setAcceptedRoomCode(result.room.code);
        if(restarting){retiredRooms.current.add(result.room.code);setAcceptedRoomCode(null);setDismissed(result.room.code);acceptRoom(null);}
        else {acceptRoom(result.room);setDismissed(action==='discardLocal'?result.room?.code:null);}
        setCard('');
        // Ordinary rolls and moves cannot change the practice wallet.
        // Preserve refreshes at entry, settlement, forfeit and cancellation.
        const ordinaryMove=livePractice&&['roll','move'].includes(action)&&before?.stage==='playing'&&result.room?.stage==='playing'&&before.code===result.room.code;
        if(!ordinaryMove){refreshWallet();if(setup)refreshGameWallet().catch(()=>{});}
      }
      return true;
    }catch(e){
      if(e.status>=400 && e.status<500)retry.current=null;
      if(alive.current)setError(e.message);
      try{
        const latest=await api(base+'/state');
        if(alive.current){acceptRoom(latest.room);refreshWallet();}
      }catch{if(alive.current)setReady(false);}
    }finally{version.current++;lock.current=false;if(alive.current)setBusy(false);}
  }
  const act=(name,extra)=>send(name,{code:r.code,revision:r.revision,...extra});
  const me=r?.mode==='pass'?r.turn:r?.meColor;
  const turn=game==='ludo'?r?.turn:r?.game?.players?.[r.game.currentIndex]?.id;
  const myTurn=ready&&!busy&&r?.stage==='playing'&&turn===me;
  const info=<>{!ready&&<p role="status">Connecting to match…</p>}
    {error&&<p role="alert">{error}</p>}
    <p>Available balance · {balance===null?'Syncing…':rupees(balance)}</p></>;
  // A previously active practice table is not the newly selected match.
  // Require an explicit resume; never silently replace the selected setup.
  if(setup&&game==='ludo'&&r&&!closed(r)&&r.gameType===game&&(acceptedRoomCode!==r.code||r.stage==='paused'))return <div className="ludo-lobby"><section className="ludo-lobby-card ludo-compact-lobby">
    <h2 className="ludo-lobby-title">Existing Match</h2>
    <p className="ludo-small" style={{color:'#d9e4ef',margin:'0 0 8px'}}>Play balance · No cash value</p>
    <p style={{margin:'8px 0'}}>Previous match: {({pass:'Local Friends',friends:'Online Friends',online:'Play Online',bots:'Bots'})[r.mode]||'Ludo'} · {r.count} players · {rupees(r.stakePaise)} entry each</p>
    <div className="ludo-payout" style={{textAlign:'center',margin:'8px 0'}}>New selection: {count} players · {practiceEntry(stake)} per player<br/><small>No new entry charged.</small></div>
    {r.stage==='paused'&&<p>Saved match · Your board is paused.</p>}
    <button className="ludo-play-button" disabled={busy||!ready} onClick={()=>r.stage==='paused'?act('resumeLocal'):setAcceptedRoomCode(r.code)}>Resume Match</button>
    {localPractice&&(!discardPrompt?<button className="ludo-play-button" disabled={busy||!ready} onClick={()=>setDiscardPrompt(true)}>New Match</button>:<div className="ludo-payout"><p>Discard the previous local practice match? Its play credits will be refunded. Confirm the new entry separately.</p><button className="ludo-play-button" disabled={busy||!ready} onClick={async()=>{if(await act('discardLocal'))setDiscardPrompt(false);}}>Yes, Start New Match</button><button className="ludo-back-button" disabled={busy} onClick={()=>setDiscardPrompt(false)}>Cancel</button></div>)}
    {onlineRestart&&((onlineNewPrompt?.code!==r.code||onlineNewPrompt?.action!==onlineRestart)?<button className="ludo-play-button" style={newMatchButtonStyle} disabled={busy||!ready} onClick={()=>setOnlineNewPrompt({code:r.code,action:onlineRestart})}>+ Start New Match</button>:<div className="ludo-payout" role="group" aria-label="Confirm new match"><p>{onlineRestart==='forfeitOnline'?(r.players.length===2?'Leave this match? Your opponent wins and your entry will not be refunded.':'Leave this match? Your pins will be removed. Your entry stays in the prize pool.'):'Cancel the previous search? Any reserved entry will be refunded.'}</p><button className="ludo-play-button" disabled={busy||!ready} onClick={async()=>{if(await act(onlineRestart))setOnlineNewPrompt(null);}}>Yes, Start New Match</button><button className="ludo-back-button" disabled={busy} onClick={()=>setOnlineNewPrompt(null)}>Cancel</button></div>)}
    {setup&&mode==='online'&&r.mode==='online'&&r.stage==='playing'&&r.count>2&&<p className="ludo-small">This multiplayer match is still active. Resume it until it finishes.</p>}
    {error&&<p role="alert">{error}</p>}
    <button className="ludo-back-button" disabled={busy} onClick={onBack}>Back to Lobby</button>
  </section></div>;
  if(setup&&game==='ludo'&&((!r&&mode==='online')||(r?.mutualConfirm&&['waiting','confirming','cancelled'].includes(r.stage))))return <PracticeMatchSearch room={r} count={r?.count??count} stake={stake} ready={ready} busy={busy} balance={balance} error={error} send={send} onBack={onBack}/>;
  if(!r&&setup){
    const joining=mode==='friends'&&Boolean(code);
    const validCode=!joining||/^\d{5}$/.test(code)||/^[A-F0-9]{24}$/.test(code);
    const debit=stake*(mode==='pass'?count:1);
    return <div className="ludo-lobby"><section className="ludo-lobby-card ludo-compact-lobby">
      <h2>{({pass:'Local Friends',friends:'Online Friends',online:'Play Online'})[mode]}</h2>{info}
      <p>{count} players · {rupees(stake)} per seat</p>
      {mode==='online'&&<p>Computer players may fill empty seats after 15 seconds.</p>}
      {mode==='pass'&&<p>All seats use this wallet. Winner payout returns here.</p>}
      {Number.isInteger(feePercent)&&<p>Winner gets {rupees(stake*count-Math.floor(stake*count*feePercent/100))} after {feePercent}% fee.</p>}
      {!validCode&&<p>Enter the 5-digit invite code.</p>}
      {balance!==null&&balance<debit&&<p>Insufficient balance for {rupees(debit)}.</p>}
      <button className="ludo-play-button" disabled={!canEnter||!validCode} onClick={()=>send(joining?'join':'create',{mode,count,size,code:joining?code:undefined,stakePaise:stake,feePercent})}>{busy?'Joining…':'Confirm entry · '+rupees(debit)}</button>
      <button className="ludo-back-button" disabled={busy} onClick={onBack}>Back</button>
    </section></div>;
  }
  if(!r)return <section className="bl-card"><h2>{game==='ludo'?'Ludo':'Saanp-Sidhi'}</h2>{info}
    <label>Table <select value={mode} onChange={e=>setMode(e.target.value)}>
      {game==='ludo'&&<option value="pass">Local friends · one device</option>}<option value="online">Online players</option><option value="friends">Private room</option><option value="bots">Computer players</option></select></label>
    <label> Seats <select value={count} onChange={e=>setCount(Number(e.target.value))}>{[2,3,4].map(n=><option key={n}>{n}</option>)}</select></label>
    {game==='snake'&&<label> Tiles <select value={size} onChange={e=>setSize(Number(e.target.value))}><option>60</option><option>100</option></select></label>}
    {game==='ludo'&&<div className="ludo-fees">{[10,50,100,200,500,1000].map(n=><button className="ludo-option" key={n} aria-pressed={Number(entry)===n} onClick={()=>setEntry(String(n))}>₹{n}</button>)}</div>}
    <p><label>Entry (₹) <input inputMode="decimal" value={entry} onChange={e=>setEntry(e.target.value)}/></label></p>
    <p>Platform fee · {Number.isInteger(feePercent)?feePercent+'%':'Loading…'}</p>
    {mode==='pass'&&<p>Shared wallet funds {count} seats · total {rupees(stake*count)}. The winner payout returns to this wallet.</p>}
    {mode!=='friends'&&mode!=='pass'&&<p>{mode==='bots'?'Computer-controlled seats use funded entries.':'Open seats can fill with computer players after 15 seconds.'}</p>}
    <button disabled={!canEnter} onClick={()=>send('create',{count,size,mode,stakePaise:stake,feePercent})}>Enter for {rupees(stake)}</button>
    {mode==='friends'&&<p><label>Room code <input maxLength={24} value={code} onChange={e=>setCode(e.target.value.trim().toUpperCase())}/></label>
      <button disabled={!canEnter||!/^[A-F0-9]{24}$/.test(code)} onClick={()=>send('join',{code,stakePaise:stake,feePercent})}>Join for {rupees(stake)}</button></p>}
    {onPractice&&<button onClick={onPractice}>Play practice</button>} <button onClick={onBack}>Back</button></section>;
  if(r.gameType!==game)return <section className="bl-card"><p>Resume your active {r.gameType==='snake'?'Saanp-Sidhi':'Ludo'} match from the lobby.</p><button onClick={onBack}>Lobby</button></section>;
  if(setup&&game==='ludo'&&r.stage==='waiting')return <div className="ludo-lobby"><section className="ludo-lobby-card ludo-compact-lobby">
    <h2 className="ludo-lobby-title">{r.mode==='friends'?'Invite Friends':'Finding Players'}</h2>
    <p className="ludo-small">{r.players.length}/{r.count} players joined · {rupees(r.stakePaise)} entry each</p>
    {r.mode==='friends'&&<><div className="ludo-group-label">Invite Code</div><div className="bl-code">{r.inviteCode||r.code}</div><button className="ludo-option" onClick={()=>navigator.clipboard?.writeText(r.inviteCode||r.code).catch(()=>{})}>Copy Code</button><p className="ludo-small">Share the code, player count and entry fee. Unfilled rooms expire after 5 minutes and entries are refunded.</p></>}
    {r.mode==='online'&&<p className="ludo-small">Searching for players. Computer opponents may fill empty seats after 15 seconds.</p>}
    <div className="ludo-payout">{r.players.map(p=><div key={p.color}>{p.name} · Joined</div>)}{Array.from({length:r.count-r.players.length},(_,i)=><div key={'empty'+i}>Waiting…</div>)}</div>
    {error&&<p className="ludo-lobby-error">{error}</p>}
    <button className="ludo-back-button" disabled={busy||!ready} onClick={()=>act('leave')}>Cancel &amp; Refund</button>
  </section></div>;
  const winner=r.players.find(p=>p.color===r.settlement?.winnerColor);
  if(onlinePractice&&r.stage==='finished'&&r.status?.includes('wins by forfeit.')&&r.winner){
    const won=r.winner===r.meColor;
    return <div className="ludo-lobby"><section className="ludo-lobby-card ludo-compact-lobby" style={{textAlign:'center'}}>
      <div aria-hidden="true" style={{fontSize:44,marginBottom:8}}>{won?'🏆':'🎲'}</div>
      <h2 className="ludo-lobby-title">{won?'You Win!':'Match Finished'}</h2>
      <p>{won?'Your opponent left the match.':r.players.find(p=>p.color===r.winner)?.name+' wins by forfeit.'}</p>
      {won&&<div className="ludo-payout" style={{display:'block',textAlign:'center'}}><small>Prize</small><div style={{fontSize:28,fontWeight:800,color:'#83edbc'}}>{practiceEntry(r.settlement?.prizePaise??0)}</div></div>}
      <p className="ludo-small">Play balance only · No cash value</p>
      <button className="ludo-play-button" onClick={onBack}>Back to Lobby</button>
    </section></div>;
  }
  if(game==='ludo'&&r.stage==='playing') return <><LudoScreen perspectiveColor={r.mode === 'online' ? r.meColor : null} players={r.players} pawns={r.pawns} turn={turn} canRollColor={me}
      canRoll={myTurn&&r.phase==='roll'} onRoll={()=>act('roll')} onPawnClick={p=>act('move',{pawnId:p.id})}
      movableIds={myTurn&&r.phase==='select'?legalPawns(r.pawns,me,r.dice).map(p=>p.id):[]}
      onExit={()=>{if(localPractice){setSavePrompt(true);return;}if(onlinePractice){setExitRoomCode(r.code);return;}if(window.confirm('Return to lobby? This match stays active and can be resumed.'))onBack();}} winner={r.winner} animateMoves turnDeadline={r.turnDeadline||r.dueAt}
      modeLabel={({pass:'Local Friends',friends:'Online Friends',online:'Live Online',bots:'vs Bots'})[r.mode]||'Ludo'}
      matchEntryFee={r.stakePaise/100} winAmount={(r.stakePaise*r.count-Math.floor(r.stakePaise*r.count*r.feePercent/100))/100}
      matchInfo={(onlinePractice?((r.departures?.length?r.departures.map(p=>p.name).join(', ')+' left the table. Their entries stay in the prize pool. · ':'')+'Play balance · No cash value'):'Entry '+rupees(r.stakePaise)+' · Fee '+r.feePercent+'%')+(error?' · '+error:!ready?' · Reconnecting…':'')}
      status={r.status}/>{onlinePractice&&exitRoomCode===r.code&&<OnlineExitDialog forfeits={canForfeitFromBoard} remaining={r.players.length-1} busy={busy} ready={ready} error={error} onNo={()=>setExitRoomCode(null)} onYes={async()=>{if(canForfeitFromBoard){if(await act('forfeitOnline')){setExitRoomCode(null);onBack();}}else{setExitRoomCode(null);onBack();}}}/>}{savePrompt&&localPractice&&<div className="ludo-end-modal ludo-exit-modal" role="dialog" aria-modal="true" aria-label="Save local match"><div className="ludo-end-card ludo-exit-card"><h2>Save &amp; Exit?</h2><p className="ludo-end-sub">Pause this practice match and continue later from the same board.</p>{error&&<p role="alert">{error}</p>}<div className="ludo-exit-actions"><button className="ludo-play-button ludo-play-secondary" disabled={busy} onClick={()=>setSavePrompt(false)}>Continue Playing</button><button className="ludo-play-button" disabled={busy||!ready} onClick={async()=>{if(await act('pauseLocal')){setSavePrompt(false);onBack();}}}>Save &amp; Exit</button></div></div></div>}</>;
  return <div className="bl-match"><section className="bl-card">{info}
    <p>Entry {rupees(r.stakePaise)} · Fee {r.feePercent}%</p>
    <p>{r.players.map(p=>p.name+(p.computer?' (computer)':p.color===me?' (you)':'')).join(' · ')}</p>
    {r.stage==='waiting'&&<><h2>Waiting for players · {r.players.length}/{r.count}</h2>
      {r.mode==='friends'&&<div className="bl-invite-code"><p>Invite Code</p><div className="bl-code">{r.inviteCode||r.code}</div><button type="button" onClick={()=>navigator.clipboard?.writeText(r.inviteCode||r.code).catch(()=>{})}>Copy Code</button><p>Share the code, {r.count} players and {rupees(r.stakePaise)} entry fee with your friend.</p><p>Room expires after 5 minutes. Unfilled rooms are refunded.</p></div>}
      <button disabled={busy||!ready} onClick={()=>act('leave')}>Cancel table and refund entries</button></>}
    {closed(r)&&<><h2>{r.settlement?.refunded?'Entry refunded':winner?.name+' wins'}</h2>
      <p>{r.settlement?.refunded?rupees(r.stakePaise)+' returned to each funded seat.':
        'Winner payout '+rupees(r.settlement.prizePaise)+' · Platform fee '+rupees(r.settlement.feePaise)}</p>
      <button onClick={()=>{if(setup){onBack();return;}setDismissed(r.code);setError('');}}>Choose next match</button></>}
    <button onClick={onBack}>{closed(r)?'Lobby':'Back to lobby · resume later'}</button>
    </section>
    {(r.stage==='playing'||(game==='ludo'&&r.stage==='finished'))&&(game==='ludo'?<LudoScreen perspectiveColor={r.mode === 'online' ? r.meColor : null} players={r.players} pawns={r.pawns} turn={turn} canRollColor={me}
      canRoll={myTurn&&r.phase==='roll'} onRoll={()=>act('roll')} onPawnClick={p=>act('move',{pawnId:p.id})}
      movableIds={myTurn&&r.phase==='select'?legalPawns(r.pawns,me,r.dice).map(p=>p.id):[]}
      onExit={onBack} winner={r.winner} animateMoves matchEntryFee={r.stakePaise/100} modeLabel={setup?'Play balance':'Paid match'} status={r.status}/>:
      <section className="bl-card bl-snake"><p>{r.status} · Dice {r.game.lastDice||'—'}</p>
        <div className="snk-board-frame"><SnakeBoard game={r.game} selectTarget={myTurn?card:null}
          onTileClick={tile=>{if(myTurn&&card==='drop')act('card',{card:'drop',target:tile});}}/></div>
        <button disabled={!myTurn} onClick={()=>act('roll')}>Roll dice</button>
        {myTurn&&<><button onClick={()=>act('card',{card:'shield'})}>Shield</button>
          <button onClick={()=>setCard('swap')}>Swap</button><button onClick={()=>setCard('drop')}>Trap</button>
          {card==='swap'&&r.game.players.filter(p=>p.id!==me).map(p=><button key={p.id} onClick={()=>act('card',{card:'swap',target:p.id})}>{p.name}</button>)}</>}
      </section>)}</div>;
}


function OnlineExitDialog({forfeits,remaining,busy,ready,error,onNo,onYes}) {
  const noButton=useRef(null);
  useEffect(()=>{noButton.current?.focus();},[]);
  return <div className="ludo-end-modal ludo-exit-modal" role="presentation">
    <section className="ludo-end-card ludo-exit-card" role="dialog" aria-modal="true" aria-labelledby="online-exit-title" aria-describedby="online-exit-description" onKeyDown={e=>{if(e.key==='Escape'&&!busy){e.preventDefault();onNo();}if(e.key==='Tab'){const buttons=Array.from(e.currentTarget.querySelectorAll('button:not(:disabled)'));if(!buttons.length)return;const first=buttons[0],last=buttons[buttons.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}} style={{width:'min(90vw,380px)',boxSizing:'border-box',background:'linear-gradient(155deg,#172d46,#101a2b)',border:'1px solid #efbc4a',borderRadius:18,boxShadow:'0 16px 55px #0008',color:'#fff',textAlign:'center'}}>
      <div aria-hidden="true" style={{fontSize:34,lineHeight:1,margin:'4px 0 10px'}}>🚪</div>
      <h2 id="online-exit-title" style={{color:'#ffda69',margin:'4px 0 12px'}}>Exit Match?</h2>
      <p id="online-exit-description" style={{lineHeight:1.45,margin:'0 0 12px',color:'#e6edf7'}}>{forfeits?(remaining===1?'Your opponent will win. Your entry will not be refunded.':'Your pins will be removed. The other players will continue. Your entry stays in the prize pool. No refund.'):'This match will stay active. You can resume it later.'}</p>
      {error&&<p className="ludo-lobby-error" role="alert">{error}</p>}
      <div className="ludo-exit-actions" style={{gridTemplateColumns:'1fr 1fr',gap:10}}>
        <button ref={noButton} type="button" className="ludo-play-button" style={{background:'linear-gradient(135deg,#087a54,#0b604a)',border:'1px solid #65e2b1',color:'#fff',minHeight:44,margin:0}} disabled={busy} onClick={onNo}>No, Stay</button>
        <button type="button" className="ludo-play-button" style={{background:'linear-gradient(135deg,#d7474d,#9f2635)',border:'1px solid #f48b8b',color:'#fff',minHeight:44,margin:0}} disabled={busy||(forfeits&&!ready)} onClick={onYes}>{busy?'Exiting…':'Yes, Exit'}</button>
      </div>
    </section>
  </div>;
}

const practiceEntry=paise=>paise===0?'FREE':'Rs '+(paise/100).toLocaleString('en-IN',{maximumFractionDigits:2});
const newMatchButtonStyle={width:'100%',minHeight:44,background:'linear-gradient(135deg,#087a54,#0b604a)',color:'#fff',border:'1px solid #64e9b0',borderRadius:10,boxShadow:'0 3px 12px rgba(29,210,146,.18)',fontWeight:800,marginTop:8};
function PracticeMatchSearch({room,count,stake,ready,busy,balance,error,send,onBack}) {
  const [offers,setOffers]=useState([]),[listError,setListError]=useState(''),[selected,setSelected]=useState(null),[seconds,setSeconds]=useState(0);
  const stage=room?.stage||'idle', waiting=stage==='waiting', confirming=stage==='confirming';
  const canSwitch=stage==='idle'||stage==='cancelled'||(waiting&&room.players.length===1);
  useEffect(()=>{
    if(confirming)return;
    let active=true,timer;
    async function refresh(){try{const data=await api('/play/board/directory?count='+count);if(active){setOffers(data.rooms||[]);setListError('');}}catch(e){if(active){setOffers([]);setListError('Could not refresh available players.');}}finally{if(active)timer=setTimeout(refresh,4000);}}
    refresh();return ()=>{active=false;clearTimeout(timer);};
  },[count,confirming,room?.code]);
  useEffect(()=>{
    if(!room?.dueAt){setSeconds(0);return;}
    const remaining=Math.max(0,room.dueAt-(room.serverTime??Date.now())),start=performance.now();
    const tick=()=>setSeconds(Math.max(0,Math.ceil((remaining-(performance.now()-start))/1000)));
    tick();const timer=setInterval(tick,200);return ()=>clearInterval(timer);
  },[room?.dueAt,room?.serverTime]);
  useEffect(()=>{setSelected(null);},[room?.code,stage]);
  const choice=offers.find(o=>o.code===selected);
  const myConfirmed=room?.confirmed?.includes(room.meColor);
  const start=()=>send('searchOnline',{count,stakePaise:stake});
  const leave=()=>send('leave',{code:room.code,revision:room.revision});
  return <div className="ludo-lobby"><section className="ludo-lobby-card ludo-compact-lobby">
    <h2 className="ludo-lobby-title">{confirming?'Match Found':waiting?'Finding Players':stage==='cancelled'?'Search Ended':'Play Online'}</h2>
    <p className="ludo-small" style={{color:'#d9e4ef',margin:'0 0 8px'}}>Play balance · No cash value</p>
    <div className="ludo-payout" style={{textAlign:'center'}}>
      <div style={{fontWeight:700}}>{count} Players · Entry: {practiceEntry(room?.stakePaise??stake)} per player</div>
      {(waiting||confirming)&&<><div style={{fontSize:32,fontWeight:800,color:'#ffdb69',fontVariantNumeric:'tabular-nums'}}>{String(Math.floor(seconds/60)).padStart(2,'0')}:{String(seconds%60).padStart(2,'0')}</div><div>{confirming?'Confirm to start':room.players.length+' / '+count+' joined'}</div></>}
      {stage==='cancelled'&&<p>{room.status}</p>}

    </div>
    {(waiting||confirming)&&<div className="ludo-payout" style={{display:'grid',gap:9,textAlign:'left'}}>{room.players.map(p=>{const confirmed=room.confirmed?.includes(p.color);return <div key={p.color} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,minWidth:0}}><strong style={{overflowWrap:'anywhere',minWidth:0}}>{p.name}{p.color===room.meColor?' (You)':''}</strong><span style={{fontSize:12,flexShrink:0,color:confirmed?'#83edbc':'#ffdc80'}}>{confirming?(confirmed?'✓ Ready':'Waiting'):'Joined'}</span></div>;})}</div>}
    {confirming?<><div className="ludo-payout" style={{display:'grid',gap:6,textAlign:'left'}}><div style={{display:'flex',justifyContent:'space-between',gap:8}}><span>Winner gets</span><strong style={{color:'#83edbc'}}>Rs {((room.stakePaise*room.count-Math.floor(room.stakePaise*room.count*room.feePercent/100))/100).toLocaleString('en-IN',{maximumFractionDigits:2})}</strong></div><div style={{display:'flex',justifyContent:'space-between',gap:8}}><span>Fee</span><strong>{room.feePercent}%</strong></div></div><p className="ludo-small">Everyone must confirm before entry is charged.</p><button className="ludo-play-button" disabled={busy||!ready||myConfirmed||seconds===0} onClick={()=>send('confirmOnline',{code:room.code,revision:room.revision})}>{myConfirmed?'Waiting for others…':'Confirm Match'}</button><button className="ludo-back-button" disabled={busy||!ready} onClick={()=>send('declineOnline',{code:room.code,revision:room.revision})}>Cancel</button></>:<>
      {(stage==='idle'||stage==='cancelled')&&<button className="ludo-play-button" disabled={busy||!ready||(stake>0&&(balance===null||balance<stake))} onClick={start}>{busy?'Searching…':'Find Match'}</button>}
      <div className="ludo-group-label" style={{marginTop:14}}>Available Players</div>
      {offers.length===0&&<p className="ludo-small">{listError||'No players available right now.'}</p>}
      <div style={{display:'grid',gap:8,maxHeight:220,overflowY:'auto'}}>{offers.map(o=><button className="ludo-option" type="button" key={o.code} aria-pressed={selected===o.code} disabled={busy||!canSwitch} style={{textAlign:'left',padding:10}} onClick={()=>setSelected(o.code)}><strong>{o.names.join(', ')}</strong><span style={{float:'right',color:'#ffe17a'}}>{practiceEntry(o.stakePaise)}</span><small style={{display:'block'}}>{o.seats}/{o.count} players joined · Fee {o.feePercent}%</small></button>)}</div>
      {choice&&<><p>Entry: {practiceEntry(choice.stakePaise)} per player. Everyone must confirm.</p><button className="ludo-play-button" disabled={busy||!ready||!canSwitch||(choice.stakePaise>0&&(balance===null||balance<choice.stakePaise))} onClick={()=>send('switchOnline',{code:choice.code,count:choice.count,stakePaise:choice.stakePaise})}>Request Match</button></>}
      {waiting?<button className="ludo-back-button" disabled={busy||!ready} onClick={leave}>Cancel Search</button>:<button className="ludo-back-button" disabled={busy} onClick={onBack}>Back to Lobby</button>}
      {waiting&&!canSwitch&&<p className="ludo-small">Cancel your current search before choosing another table.</p>}
    </>}
    {error&&<p role="alert" className="ludo-lobby-error">{error}</p>}
  </section></div>;
}
