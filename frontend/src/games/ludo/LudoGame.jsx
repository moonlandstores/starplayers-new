import useLocalTurn from './Shared/useLocalTurn.js';
import LudoLobby from './LudoLobby';
import PlayOnline, {startPublicMatch} from './PlayOnline/PlayOnline';
import OnlineFriends, {startFriendMatch} from './OnlineFriends/OnlineFriends';
import {botSeat} from './Bots/BotLogic.js';
import {localSeat} from './LocalFriends/LocalLogic.js';
import useLiveConnection from './Shared/useLiveConnection.js';
import { BoardGameEntry, CashBoard } from '../shared/BoardLive.jsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import LudoScreen from './LudoScreen';
import { socketCommand } from '../shared/playOnline.js';
import { HOP_MS, ludoSound } from './ludoSound';
import {
  COLORS_BY_COUNT,
  createPawns,
  legalPawns,
  projectedMove,
  completeMove,
  nextColor,
  isWinner,
  firstPlayerName,
  demoPayout,
  fairRoll,
  getGlobalPos,
  SAFE_SQUARES,
} from './ludoEngine';
import './Ludo.css';
import { readPractice, writePractice } from '../../practice.js';
import { usePracticeFee } from '../../usePracticeFee.js';

const img = '/images/LudoImages';

function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem('user') || '{}');
  } catch {
    return {};
  }
}

function syncStoredCoins(coins) {
  writePractice(coins, 'ludo');
}

function getInitialRoomCode() {
  try {
    const raw = new URLSearchParams(location.search).get('room') || '';
    return raw.trim().toUpperCase().slice(0, 12);
  } catch {
    return '';
  }
}

const initialGame = {
  stage: 'lobby',
  mode: 'bots',
  playerCount: 2,
  entryFee: 100,
  wallet: getStoredUser().coins ?? 0,
  colors: [],
  players: [],
  pawns: [],
  turnColor: null,
  phase: 'roll',
  pendingRoll: null,
  sixCount: 0,
  completedMoves: 0,
  movingPawnId: null,
  rollingColor: null,
  winnerColor: null,
  status: '',
  meColor: null,
  waitingCount: 0,
  roomCode: '',
  revision: 0,
};

function getSocketUrl() {
  if (typeof window === 'undefined') return '';
  if (window.LUDO_SOCKET_URL) return window.LUDO_SOCKET_URL;
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    return `http://${location.hostname}:5001`;
  }
  return location.origin;
}

function displayName(color, mode, playerName, colors = COLORS_BY_COUNT[4]) {
  if (mode === 'bots') {
    return color === 'blue'
      ? playerName || 'You'
      : `Player ${colors.filter(c => c !== 'blue').indexOf(color) + 2}`;
  }
  return mode === 'pass' && color === colors[0] ? playerName : `Player ${colors.indexOf(color) + 1}`;
}

function safeSound(key) {
  try {
    ludoSound[key]?.();
  } catch {
    /* Audio is optional on restricted browsers */
  }
}

export default function LudoGame({onExit}) {
  return <BoardGameEntry game="ludo" onExit={onExit} >
    <PracticeLudoGame onExit={onExit} />
  </BoardGameEntry>;
}

function PracticeLudoGame({ onExit }) {
  const storedUser = getStoredUser();
  const initialRoom = getInitialRoomCode();
  const [table,setTable]=useState(null);
  const [resumeRoom,setResumeRoom]=useState(null);
  const [mode, setMode] = useState(initialRoom ? 'friends' : 'online');
  const [roomCode, setRoomCode] = useState(initialRoom);
  const [count, setCount] = useState(2);
  const [entryFee, setEntryFee] = useState(0);
  const feeConfig = usePracticeFee('ludo', count);
  const [starting, setStarting] = useState(false);
  const startGuard = useRef(false);
  const name = firstPlayerName(storedUser.name);
  const [localDeadline, setLocalDeadline] = useState(null);
  const [showExitPrompt, setShowExitPrompt] = useState(false);
  const localTurnRef = useRef({ turnColor: null, phase: null, deadline: null });
  const botClock = useRef(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [liveBusy, setLiveBusy] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);
  const [liveLobby, setLiveLobby] = useState({ online: 0, friends: [], invites: [] });
  const [game, setGame] = useState(() => ({
    ...initialGame,
    wallet: storedUser.coins ?? 0,
    roomCode: initialRoom,
  }));

  const gameRef = useRef(game);
  const timers = useRef(new Set());
  const socketRef = useRef(null);
  const generation = useRef(0);
  const movingLock = useRef(false);
  const liveLock = useRef(false);
  const liveAnimationId = useRef(0);
  const liveAnimationTimer = useRef(null);
  const liveDiceTimer = useRef(null);

  const updateGame = useCallback((updater) => {
    const prev = gameRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    gameRef.current = next;
    setGame(next);
    return next;
  }, []);

  const delay = useCallback((fn, ms) => {
    const id = setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
    return id;
  }, []);

  const cleanupSocket = useCallback(() => {
    if (socketRef.current) {
      const s = socketRef.current;
      socketRef.current = null;
      s.removeAllListeners?.();
      s.disconnect();
    }
    liveAnimationId.current += 1;
    clearTimeout(liveAnimationTimer.current);
    clearTimeout(liveDiceTimer.current);
    setSocketConnected(false);
  }, []);

  const clearActions = useCallback(() => {
    generation.current += 1;
    for (const t of timers.current) clearTimeout(t);
    timers.current.clear();
    movingLock.current = false;
    liveLock.current = false;
    setLiveBusy(false);
  }, []);

  const applyServerRoom = useCallback(
    (room, fallbackMode) => {
      if (!room) return;
      const prev = gameRef.current;
      // A stale network response must not replace an active local game.
      if (prev.stage !== 'lobby' && ['pass', 'bots'].includes(prev.mode)) return;
      if (
        room.code && prev.roomCode === room.code && prev.stage !== 'lobby' &&
        Number.isFinite(room.revision) && Number.isFinite(prev.revision) &&
        room.revision <= prev.revision
      ) return;
      const activeMode = room.mode || fallbackMode || prev.mode || 'online';
      const nextStage =
        room.stage === 'finished' || room.winner || room.winnerColor
          ? 'finished'
          : room.stage === 'waiting'
            ? 'matching'
            : room.stage === 'cancelled'
              ? 'lobby'
              : 'playing';

      const players = Array.isArray(room.players)
        ? room.players.map((p) => ({
            ...p,
            name: p.computer ? String(p.name || 'Player').replace(/\s*\(CPU\)$/, '') : firstPlayerName(p.name),
          }))
        : prev.players;

      const desktop = typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      // A repeated dice face is still a new roll. The server's roll transition
      // identifies it even if the numeric face is unchanged.
      const repeatedDesktopRoll = desktop && prev.stage === 'playing' && prev.phase === 'roll' &&
        /rolled|no legal|three sixes/i.test(room.status || '') &&
        (room.phase !== prev.phase || (room.turnColor ?? room.turn) !== prev.turnColor || room.status !== prev.status);
      const diceChange = room.players?.find((p) =>
        prev.players?.some((old) => old.color === p.color && old.diceValue !== p.diceValue)
      ) || (repeatedDesktopRoll ? room.players?.find(p=>p.color===prev.turnColor) : null);
      const rollingColor = room.rollingColor || diceChange?.color || null;
      const movedPawn = room.pawns?.find((p) => {
        const old = prev.pawns?.find((x) => x.id === p.id);
        return old && old.pos !== p.pos && p.pos >= 0;
      });
      const oldMovedPawn = movedPawn && prev.pawns.find((p) => p.id === movedPawn.id);
      const path = movedPawn && oldMovedPawn
        ? (oldMovedPawn.pos < 0
            ? [0]
            : Array.from({ length: Math.max(0, movedPawn.pos - oldMovedPawn.pos) }, (_, i) => oldMovedPawn.pos + i + 1))
        : [];
      const isAnimatingMove = path.length > 0 && prev.pawns?.length;
      const movingPawnId = isAnimatingMove ? movedPawn.id : room.movingPawnId || null;
      const winnerColor = room.winnerColor || room.winner || null;

      if (diceChange) {
        safeSound('dice');
        if (diceChange.diceValue === 6) safeSound('six');
        clearTimeout(liveDiceTimer.current);
        liveDiceTimer.current = setTimeout(() => {
          if (gameRef.current.revision === room.revision) {
            updateGame((g) => ({ ...g, rollingColor: null }));
          }
        }, 420);
      }
      if (winnerColor && winnerColor !== prev.winnerColor) safeSound('win');
      if (!isAnimatingMove && room.pawns?.some((p) =>
        p.pos === -1 && prev.pawns?.some((old) => old.id === p.id && old.pos >= 0)
      )) safeSound('kill');

      if (room.code) setRoomCode(room.code);

      const nextGame = (g, pawns = room.pawns, moving = movingPawnId) => ({
        ...g,
        mode: activeMode,
        stage: nextStage,
        roomCode: room.code || g.roomCode,
        revision: room.revision ?? g.revision,
        turnDeadline: room.turnDeadline ?? null,
        playerCount: room.count ?? room.playerCount ?? g.playerCount,
        colors: room.colors ?? players.map((p) => p.color),
        players,
        pawns: pawns ?? g.pawns,
        turnColor: room.turnColor ?? room.turn ?? g.turnColor,
        phase: room.phase ?? g.phase,
        pendingRoll: room.pendingRoll ?? room.dice ?? null,
        rollingColor,
        movingPawnId: moving,
        winnerColor,
        meColor: room.meColor ?? g.meColor,
        waitingCount: players.length || room.waitingCount || g.waitingCount,
        status:
          room.status ||
          (nextStage === 'matching'
            ? activeMode === 'friends'
              ? `Room ${room.code || ''} — waiting for friends…`
              : 'Finding live players…'
            : g.status),
      });
      if (isAnimatingMove) {
        clearTimeout(liveAnimationTimer.current);
        const animationId = ++liveAnimationId.current;
        updateGame((g) => nextGame(g, prev.pawns, movedPawn.id));
        const positions = oldMovedPawn.pos < 0
          ? [0]
          : Array.from({ length: movedPawn.pos - oldMovedPawn.pos }, (_, i) => oldMovedPawn.pos + i + 1);
        let index = 0;
        const animateStep = () => {
          if (animationId !== liveAnimationId.current) return;
          if (index >= positions.length) {
            const captured = room.pawns.some((p) => p.pos === -1 && prev.pawns.some((old) => old.id === p.id && old.pos >= 0));
            if (captured) safeSound('kill');
            updateGame((g) => nextGame(g, room.pawns, null));
            return;
          }
          const pos = positions[index++];
          updateGame((g) => ({
            ...g,
            pawns: g.pawns.map((p) => p.id === movedPawn.id ? { ...p, pos } : p),
            movingPawnId: movedPawn.id,
          }));
          safeSound('step');
          const global = getGlobalPos(movedPawn.color, pos);
          if (global != null && SAFE_SQUARES.includes(global)) safeSound('safe');
          liveAnimationTimer.current = setTimeout(animateStep, HOP_MS);
        };
        liveAnimationTimer.current = setTimeout(animateStep, 40);
      } else {
        liveAnimationId.current += 1;
        clearTimeout(liveAnimationTimer.current);
        updateGame((g) => nextGame(g));
      }
    },
    [name, updateGame]
  );

  useLiveConnection({mode, enabled: !table, applyServerRoom, cleanupSocket, socketRef, gameRef, setLiveLobby, setResumeRoom, setError, setSocketConnected, getSocketUrl});

  // Wallet balance sync
  useEffect(() => {
    const localCoins = getStoredUser().coins;
    if (typeof localCoins === 'number') {
      updateGame((g) => ({ ...g, wallet: localCoins }));
    }
    const sync = () => updateGame((g) => ({ ...g, wallet: readPractice() }));
    window.addEventListener('wallet:updated', sync);
    return () => window.removeEventListener('wallet:updated', sync);
  }, [updateGame]);

  useEffect(
    () => () => {
      generation.current += 1;
      for (const t of timers.current) clearTimeout(t);
      timers.current.clear();
      cleanupSocket();
    },
    [cleanupSocket]
  );

  const runBoardCmd = useCallback(
    async (actionName, body = {}, msg = '') => {
      if (liveLock.current) return null;
      liveLock.current = true;
      setLiveBusy(true);
      setError('');
      setNotice('');
      try {
        const res = await socketCommand(socketRef.current, 'ludo', actionName, body);
        if (res?.room) applyServerRoom(res.room, mode);
        if(actionName==='create'||actionName==='join')setResumeRoom(null);
        if (typeof res?.online === 'number') {
          setLiveLobby((old) => ({ ...old, online: res.online }));
        }
        if (msg) setNotice(msg);
        return res;
      } catch (e) {
        setError(e?.message || 'Live command failed.');
        return null;
      } finally {
        liveLock.current = false;
        setLiveBusy(false);
      }
    },
    [applyServerRoom, mode]
  );

  const performExit = useCallback(async () => {
    const g = gameRef.current;
    if ((g.mode === 'online' || g.mode === 'friends') && g.roomCode && g.stage !== 'lobby') {
      try {
        await socketCommand(socketRef.current, 'ludo', 'leave', {
          code: g.roomCode,
          revision: g.revision,
        });
      } catch {
        /* Safe exit even if already closed */
      }
    }
    clearActions();
    cleanupSocket();
    setShowExitPrompt(false);
    setError('');
    setNotice('');
    updateGame((prev) => ({ ...initialGame, wallet: prev.wallet, roomCode }));
    if (typeof onExit === 'function') onExit();
  }, [clearActions, cleanupSocket, onExit, roomCode, updateGame]);

  const exitGame = useCallback(() => {
    const g = gameRef.current;
    if (g.stage === 'playing' || g.stage === 'finished') {
      setShowExitPrompt(true);
      return;
    }
    performExit();
  }, [performExit]);

  const cancelLive = useCallback(async () => {
    const g = gameRef.current;
    if (g.roomCode) {
      await runBoardCmd('leave', { code: g.roomCode, revision: g.revision });
    }
    clearActions();
    setError('');
    setNotice('');
    updateGame((prev) => ({
      ...initialGame,
      stage: 'lobby',
      mode: prev.mode,
      wallet: prev.wallet,
      roomCode: '',
    }));
  }, [clearActions, runBoardCmd, updateGame]);

  async function startLocal() {
    safeSound('unlock');
    if(mode==='pass'&&entryFee){setTable({mode,count,entry:entryFee});return;}
    const totalEntry=mode==='pass'?entryFee*count:entryFee;
    if (startGuard.current) return;
    let feePercent = 0;
    if (entryFee > 0) {
      startGuard.current = true;
      setStarting(true);
      try {
        feePercent = await feeConfig.fresh();
        if (feePercent !== feeConfig.rate) {
          setError('Fee updated. Review the new amount and start again.');
          return;
        }
      } catch (e) {
        setError(e.message);
        return;
      } finally {
        startGuard.current = false;
        setStarting(false);
      }
    }
    safeSound('unlock');
    clearActions();
    cleanupSocket();
    movingLock.current = false;
    setError('');
    setNotice('');

    const currentWallet = readPractice();
    if (currentWallet < totalEntry) {
      setError('Your balance is too low. Check your wallet in the lobby.');
      return;
    }

    const nextWallet = currentWallet - totalEntry;
    syncStoredCoins(nextWallet);

    const colors = COLORS_BY_COUNT[count];
    const players = colors.map(color => mode === 'bots' ? botSeat(color,colors,name) : localSeat(color,colors,name));

    updateGame((g) => ({
      ...initialGame,
      mode,
      stage: 'playing',
      playerCount: count,
      entryFee,
      feePercent,
      wallet: nextWallet,
      colors,
      players,
      pawns: createPawns(colors),
      turnColor: colors[0],
      meColor: mode === 'bots' ? 'blue' : null,
      status: `${players[0].name}’s turn`,
    }));
  }

  async function startLiveMode(targetMode) {
    safeSound('unlock');
    setError('');
    setNotice('');
    const cleanName = name.trim().slice(0, 20) || 'Player';
    const setup = {runBoardCmd,count,name:cleanName,roomCode};
    if(targetMode === 'friends') await startFriendMatch(setup);
    else await startPublicMatch(setup);
  }

  function advanceTurn(color, localStatus) {
    updateGame((g) => {
      const next = nextColor(g.colors, color);
      return {
        ...g,
        turnColor: next,
        phase: 'roll',
        pendingRoll: null,
        sixCount: 0,
        rollingColor: null,
        movingPawnId: null,
        status: localStatus || `${displayName(next, g.mode, name, g.colors)}’s turn`,
      };
    });
  }

  const rollDice = useCallback(
    async (color) => {
      const g = gameRef.current;
      if (g.stage !== 'playing' || g.turnColor !== color || g.phase !== 'roll') return;
      movingLock.current = false;

      if (g.mode === 'online' || g.mode === 'friends') {
        if (g.meColor && g.meColor !== color) return;
        await runBoardCmd('roll', { code: g.roomCode, revision: g.revision, color });
        return;
      }

      const run = generation.current;
      updateGame((old) => ({
        ...old,
        phase: 'rolling',
        rollingColor: color,
        status: `${displayName(color, old.mode, name, old.colors)} is rolling the dice…`,
      }));
      safeSound('dice');
      delay(() => {
        if (generation.current !== run) return;
        const dice = fairRoll();
        const current = gameRef.current;
        if (current.turnColor !== color || current.phase !== 'rolling') return;
        const consecutive = dice === 6 ? current.sixCount + 1 : 0;
        const triple = consecutive === 3;
        const legal = triple ? [] : legalPawns(current.pawns, color, dice);
        if (dice === 6 && !triple) safeSound('six');
        updateGame((old) => ({
          ...old,
          players: old.players.map((p) => (p.color === color ? { ...p, diceValue: dice } : p)),
          rollingColor: null,
          pendingRoll: legal.length ? dice : null,
          phase: legal.length ? 'select' : 'no-move',
          sixCount: triple ? 0 : consecutive,
          status: triple
            ? 'Three sixes in a row. This turn is over.'
            : legal.length
              ? `Rolled ${dice}. Choose a piece for ${displayName(color, old.mode, name, old.colors)}.`
              : `Rolled ${dice}. No moves available.`,
        }));
        if (!legal.length) {
          delay(() => {
            if (generation.current === run && gameRef.current.phase === 'no-move') {
              advanceTurn(color);
            }
          }, 220);
        }
      }, 300);
    },
    [delay, name, runBoardCmd, updateGame]
  );

  const movePawn = useCallback(
    async (pawn) => {
      const g = gameRef.current;
      if (
        !pawn ||
        g.stage !== 'playing' ||
        g.phase !== 'select' ||
        movingLock.current ||
        g.turnColor !== pawn.color
      )
        return;

      if (g.mode === 'online' || g.mode === 'friends') {
        if (
          (g.meColor && g.meColor !== pawn.color) ||
          !legalPawns(g.pawns, pawn.color, g.pendingRoll).some((p) => p.id === pawn.id)
        )
          return;
        await runBoardCmd('move', {
          code: g.roomCode,
          revision: g.revision,
          pawnId: pawn.id,
        });
        return;
      }

      const move = projectedMove(g.pawns, pawn.id, g.pendingRoll);
      if (!move) return;
      movingLock.current = true;
      const run = generation.current;
      const usedDice = g.pendingRoll;

      try {
        updateGame((old) => ({
          ...old,
          phase: 'moving',
          pendingRoll: null,
          movingPawnId: pawn.id,
          status: `${displayName(pawn.color, old.mode, name, old.colors)} is moving a piece…`,
        }));
        const stepPositions =
          move.from === -1
            ? [0]
            : Array.from({ length: move.to - move.from }, (_, i) => move.from + i + 1);
        for (const nextPos of stepPositions) {
          if (generation.current !== run) return;
          updateGame((old) => ({
            ...old,
            pawns: old.pawns.map((p) => (p.id === move.pawnId ? { ...p, pos: nextPos } : p)),
            movingPawnId: move.pawnId,
          }));
          safeSound('step');
          await new Promise((resolve) => delay(resolve, HOP_MS));
          if (generation.current !== run) return;
          if (move.safe && nextPos === move.to) safeSound('safe');
        }
        if (generation.current !== run) return;
        const current = gameRef.current;
        const updated = completeMove(current.pawns, move);
        if (move.capturedIds.length) safeSound('kill');
        const won = isWinner(updated, pawn.color);
        const keepTurn = usedDice === 6 || move.capturedIds.length > 0 || move.reachedHome;

        if (won) {
          safeSound('win');
          const winPrize =
            current.mode === 'pass' || (current.mode === 'bots' && pawn.color === 'blue')
              ? demoPayout(current.entryFee, current.playerCount, current.feePercent ?? 10).prize
              : 0;
          const updatedWallet = readPractice() + winPrize;

          if (winPrize > 0) {
            syncStoredCoins(updatedWallet);
          }

          updateGame((old) => ({
            ...old,
            pawns: updated,
            completedMoves: (old.completedMoves || 0) + 1,
            movingPawnId: null,
            stage: 'finished',
            phase: 'finished',
            winnerColor: pawn.color,
            wallet: updatedWallet,
            status: `${displayName(pawn.color, old.mode, name, old.colors)} wins!`,
          }));
        } else {
          updateGame((old) => ({
            ...old,
            pawns: updated,
            completedMoves: (old.completedMoves || 0) + 1,
            movingPawnId: null,
            phase: 'roll',
            turnColor: keepTurn ? pawn.color : nextColor(old.colors, pawn.color),
            sixCount: keepTurn ? old.sixCount : 0,
            status: keepTurn
              ? `${displayName(pawn.color, old.mode, name, old.colors)} gets another turn!`
              : `${displayName(nextColor(old.colors, pawn.color), old.mode, name, old.colors)}’s turn`,
          }));
        }
      } finally {
        movingLock.current = false;
      }
    },
    [delay, name, runBoardCmd, updateGame]
  );

  useLocalTurn({game, gameRef, botClock, localTurnRef, setLocalDeadline, rollDice, movePawn});

  const payout = demoPayout(entryFee, count, feeConfig.rate ?? 10);

  if(table)return <CashBoard setup={table} game="ludo" onBack={()=>setTable(null)}/>;
  if (game.stage === 'lobby') return <LudoLobby {...{ feeConfig, notice, count, setCount, mode, setMode, setRoomCode, setEntryFee, setError, setNotice, entryFee, name, roomCode, game, payout, resumeRoom, applyServerRoom, liveBusy, runBoardCmd, error, starting, socketConnected, onExit, exitGame, setResumeRoom, setTable, startLiveMode, startLocal }} />;

  if (game.stage === 'matching') {
    const Waiting = game.mode === 'friends' ? OnlineFriends : PlayOnline;
    return <Waiting {...{game,setNotice,notice,liveBusy,cancelLive,error}} />;
  }

  const isLive = game.mode === 'online' || game.mode === 'friends';
  const manualTurnColor = isLive
    ? game.meColor || game.turnColor
    : game.mode === 'bots'
      ? 'blue'
      : game.turnColor;
  const canRoll =
    game.stage === 'playing' &&
    game.phase === 'roll' &&
    !liveBusy && !game.movingPawnId && !game.rollingColor &&
    (!isLive || !game.meColor || game.meColor === game.turnColor) &&
    manualTurnColor === game.turnColor;
  const movableIds =
    game.stage === 'playing' &&
    game.phase === 'select' &&
    !liveBusy && !game.movingPawnId && !game.rollingColor &&
    (!isLive || !game.meColor || game.meColor === game.turnColor) &&
    game.turnColor === manualTurnColor
      ? legalPawns(game.pawns, game.turnColor, game.pendingRoll).map((p) => p.id)
      : [];
  const prize =
    !isLive
      ? demoPayout(game.entryFee, game.playerCount, game.feePercent ?? 10).prize
      : null;
  const winnerName = game.players.find((p) => p.color === game.winnerColor)?.name;

  return (
    <>
      <LudoScreen
        perspectiveColor={game.mode === 'online' ? game.meColor : null}
        players={game.players}
        turnDeadline={isLive ? game.turnDeadline : localDeadline}
        pawns={game.pawns}
        turn={game.turnColor}
        rollingColor={game.rollingColor}
        canRoll={canRoll}
        canRollColor={manualTurnColor}
        onRoll={rollDice}
        onPawnClick={movePawn}
        movableIds={movableIds}
        movingPawnId={game.movingPawnId}
        winner={game.winnerColor}
        onExit={exitGame}
        winAmount={prize}
        matchEntryFee={isLive ? 0 : game.entryFee}
        status={game.status}
        modeLabel={
          game.mode === 'online'
            ? 'Live Online'
            : game.mode === 'friends'
              ? game.roomCode
                ? `Room ${game.roomCode}`
                : 'Online Friends'
              : game.mode === 'pass'
                ? 'Local Friends'
                : 'vs Bots'
        }
      />
      {showExitPrompt && (
        <div className="ludo-end-modal ludo-exit-modal" role="dialog" aria-modal="true" aria-label="Exit match confirmation">
          <div className="ludo-end-card ludo-exit-card">
            <h2>Exit Match?</h2>
            <p className="ludo-end-sub">Are you sure you want to leave this match?</p>
            <p className="ludo-end-sub">Leaving now may result in a loss.</p>
            <div className="ludo-exit-actions">
              <button type="button" className="ludo-play-button ludo-play-secondary" onClick={() => setShowExitPrompt(false)}>No, Continue</button>
              <button type="button" className="ludo-play-button" onClick={performExit}>Yes, Exit</button>
            </div>
          </div>
        </div>
      )}
      {game.stage === 'finished' && (
        <div className="ludo-end-modal" role="dialog" aria-modal="true" aria-label="Match result">
          {game.winnerColor &&
            Array.from({ length: 24 }, (_, i) => (
              <span
                key={i}
                aria-hidden="true"
                className="ludo-confetti"
                style={{
                  '--left': `${3 + ((i * 37) % 94)}%`,
                  '--delay': `${(i % 9) * -0.31}s`,
                  '--dur': `${2.2 + (i % 4) * 0.36}s`,
                  '--drift': `${(i % 2 ? -1 : 1) * (10 + (i % 23))}vw`,
                  '--color': ['#ffd347', '#28dc64', '#1aa3ff', '#ff4b4b'][i % 4],
                }}
              />
            ))}
          <section className="ludo-end-card">
            {game.winnerColor && (
              <img
                className="ludo-victory-image"
                src={`${img}/winner-${game.winnerColor}.webp`}
                alt={`${winnerName || game.winnerColor} winner crown`}
                draggable={false}
              />
            )}
            <h2>{game.winnerColor ? '🏆 WINNER!' : 'Match Finished'}</h2>
            <p className="ludo-end-name">{winnerName || game.status}</p>
            {game.mode === 'bots' &&
              game.winnerColor &&
              (game.winnerColor === 'blue' ? (
                <p className="ludo-prize-pill">💰 +₹{prize}</p>
              ) : (
                <p className="ludo-end-sub">Your opponent won the prize. Play again!</p>
              ))}
            {game.mode === 'online' && <p className="ludo-end-sub">Online match finished.</p>}
            {game.mode === 'friends' && <p className="ludo-end-sub">Friend room match finished.</p>}
            {game.mode === 'pass' && <p className="ludo-end-sub">Winner payout · ₹{prize} to the shared wallet.</p>}
            <button className="ludo-play-button" type="button" onClick={exitGame}>
              Play Again 🎲
            </button>
          </section>
        </div>
      )}
    </>
  );
}
