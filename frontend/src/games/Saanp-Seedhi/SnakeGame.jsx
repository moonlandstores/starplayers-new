import { BoardGameEntry } from '../shared/BoardLive.jsx';
import React, { useEffect, useRef, useState } from 'react';
import {
  SNAKE_COLORS, SNAKE_MAPS, REACTIONS, boardDimensions, cellCoordinates,
  createSnakeGame, currentPlayer, cardEligibility, applyCard,
  beginDice, stepTo, resolveLanding, nextTurn, matchRanks,
  expireMatch, chooseBotCard, isSuddenDeath,
} from './snakeEngine';
import { snakeSound } from './snakeSound';
import { practicePot } from './practiceEconomy';
import {usePracticeFee} from '../../usePracticeFee.js';
import { getWalletBalance, setWalletBalance } from './snakeWallet';
import './SnakeGame.css';
import BoardLive from '../shared/BoardLive.jsx';
import {computerName} from '../shared/playWithBots.js';

const imgUrl = (relPath) => new URL(`./SnakeImages/${relPath}`, import.meta.url).href;
const AVATARS = {
  blue: imgUrl('edition/avatar-you.webp'),
  red: imgUrl('edition/avatar-arya.webp'),
  green: imgUrl('edition/avatar-vir.webp'),
  yellow: imgUrl('edition/avatar-zoya.webp'),
};
const HERO_IMG = imgUrl('edition/lobby-characters.webp');
const SHIELD_IMG = imgUrl('edition/card-shield-3d.webp');
const SWAP_IMG = imgUrl('edition/card-swap-3d.webp');
const DROP_IMG = imgUrl('edition/card-drop-3d.webp');
const WINNER_BANNER_IMG = imgUrl('edition/winner-blue-banner.webp');
const diceImg = (num) => imgUrl(`dice-${num}.png`);
const cardImg = (type) => imgUrl(`edition/card-${type}-3d.webp`);

const BOT_NAMES = { red: 'Bot Arya', green: 'Bot Vir', yellow: 'Bot Zoya' };
const ENTRY_OPTIONS = [0, 10, 25, 50];
const PROFILE_KEY = 'azar-snake-practice-v1';
const INITIAL_PROFILE = {
  coins: 250,
  streak: 0,
  lastClaim: '',
  lastSpin: '',
  unlocked: ['classic'],
  skin: 'classic',
  diceSkin: 'default',
  tokenSkin: 'default',
  winChain: 0,
  bestWinChain: 0,
  missionsDate: '',
  missions: { matches: 0, swap: 0, friends: 0 },
  missionClaimed: [],
};
const DAILY_MISSIONS = [
  { id: 'matches', label: 'Play 2 matches', need: 2, coins: 35, icon: '🎮' },
  { id: 'swap', label: 'Use a swap card', need: 1, coins: 25, icon: '🔄' },
  { id: 'friends', label: 'Play with a friend in a private room', need: 1, coins: 45, icon: '👥' },
];
const CARD_INFO = {
  shield: { icon: '🛡️', name: 'Shield', desc: 'Block the next snake or trap' },
  swap: { icon: '🔄', name: 'Swap', desc: 'Swap places with another player' },
  drop: { icon: '🐍', name: 'Drop Snake', desc: 'Set a trap on an empty tile' },
};
const COLOR_HEX = { blue: '#2695ff', red: '#fb495a', green: '#19ce92', yellow: '#ffd74a' };
const SHOP_ITEMS = [
  { id: 'cyber', type: 'skin', label: 'Cyber Board', emoji: '🌌', cost: 180 },
  { id: 'jungle', type: 'skin', label: 'Jungle Board', emoji: '🌿', cost: 180 },
  { id: 'neon-dice', type: 'diceSkin', label: 'Neon Dice', emoji: '🎲', cost: 120 },
  { id: 'royal-token', type: 'tokenSkin', label: 'Royal Token', emoji: '👑', cost: 140 },
];

function dateKey(value = new Date()) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}
function dayBefore() {
  const date = new Date();
  date.setDate(date.getDate() - 1);
  return dateKey(date);
}
function normalizeMissions(profile) {
  return profile.missionsDate === dateKey()
    ? profile
    : { ...profile, missionsDate: dateKey(), missions: { matches: 0, swap: 0, friends: 0 }, missionClaimed: [] };
}
function loadProfile() {
  try {
    const base = normalizeMissions({ ...INITIAL_PROFILE, ...JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}') });
    const walletBal = getWalletBalance(null);
    return walletBal !== null ? { ...base, coins: walletBal } : base;
  } catch {
    return INITIAL_PROFILE;
  }
}

function diceFair() {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const output = new Uint32Array(1);
    const max = 2 ** 32 - (2 ** 32 % 6);
    do {
      crypto.getRandomValues(output);
    } while (output[0] >= max);
    return (output[0] % 6) + 1;
  }
  return Math.floor(Math.random() * 6) + 1;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getSocketUrl() {
  if (window.SNAKE_WS_URL) return window.SNAKE_WS_URL;
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    return `ws://${location.hostname}:5003/snake`;
  }
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/snake`;
}

function coordCenter(tile, size) {
  const { columns, rows } = boardDimensions(size);
  const c = cellCoordinates(tile, size);
  return { x: (c.x + 0.5) * 100 / columns, y: (c.y + 0.5) * 100 / rows };
}

function Ladder({ from, to, size, index }) {
  const a = coordCenter(from, size);
  const b = coordCenter(to, size);
  const { columns, rows } = boardDimensions(size);
  const ax = a.x * columns, ay = a.y * rows, bx = b.x * columns, by = b.y * rows;
  const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, px = -dy / l * 11, py = dx / l * 11;
  const countRungs = Math.max(5, Math.round(l / 35));
  const rungs = Array.from({ length: countRungs }, (_, i) => (i + 1) / (countRungs + 1));
  return (
    <g className="snk-ladder-3d" key={`ladder-${index}`}>
      {[-1, 1].map((side) => (
        <g key={side}>
          <line x1={ax + side * px + 4} y1={ay + side * py + 5} x2={bx + side * px + 4} y2={by + side * py + 5} className="snk-ladder-rail-shadow" />
          <line x1={ax + side * px} y1={ay + side * py} x2={bx + side * px} y2={by + side * py} className="snk-ladder-rail" />
          <line x1={ax + side * px - 2} y1={ay + side * py - 2} x2={bx + side * px - 2} y2={by + side * py - 2} className="snk-ladder-rail-glint" />
        </g>
      ))}
      {rungs.map((t, i) => (
        <g key={i}>
          <line x1={ax + dx * t + px} y1={ay + dy * t + py + 3} x2={ax + dx * t - px} y2={ay + dy * t - py + 3} className="snk-ladder-rung-shadow" />
          <line x1={ax + dx * t + px} y1={ay + dy * t + py} x2={ax + dx * t - px} y2={ay + dy * t - py} className="snk-ladder-rung-gold" />
          <line x1={ax + dx * t + px} y1={ay + dy * t + py - 2} x2={ax + dx * t - px} y2={ay + dy * t - py - 2} className="snk-ladder-rung-shine" />
        </g>
      ))}
    </g>
  );
}

function SnakeCurve({ from, to, size, index, temporary = false }) {
  const head = coordCenter(from, size);
  const tail = coordCenter(to, size);
  const { columns, rows } = boardDimensions(size);
  const x1 = head.x * columns, y1 = head.y * rows, x2 = tail.x * columns, y2 = tail.y * rows;
  const w = (index % 2 === 0 ? 1 : -1) * Math.min(62, Math.abs(y2 - y1) * 0.2 + 25);
  const middle = (x1 + x2) / 2 + w;
  const path = `M ${x1} ${y1} C ${x1 + w * 2} ${y1 + Math.abs(y2 - y1) * 0.24}, ${middle - w * 1.1} ${y2 - Math.abs(y2 - y1) * 0.34}, ${middle} ${(y1 + y2) / 2} S ${x2 + w * 0.7} ${y2 - 18}, ${x2} ${y2}`;
  const angle = Math.atan2(y1 - y2, x1 - x2) * 180 / Math.PI;
  const color = temporary ? 'url(#snk-snake-temp)' : `url(#snk-snake-${index % 4})`;
  return (
    <g className={`snk-serpent ${temporary ? 'snk-serpent-temporary' : ''}`} key={`snake-${index}`}>
      <path d={path} className="snk-serpent-under" />
      <path d={path} stroke={color} className="snk-serpent-body" />
      <path d={path} className="snk-serpent-gloss" />
      <path d={path} className="snk-serpent-scales" />
      <g transform={`translate(${x1} ${y1}) rotate(${angle})`} className="snk-snake-head">
        <path d="M -18 -9 C -26 -24 6 -24 18 -12 Q 34 -9 31 5 Q 23 19 0 16 Q -19 17 -18 -9 Z" fill={color} stroke="#301332" strokeWidth="3" />
        <path d="M 13 5 Q 31 5 31 10 Q 17 18 0 10" fill="#f7ad79" stroke="#391a35" strokeWidth="1.3" />
        <ellipse cx="-5" cy="-12" rx="7" ry="6" fill="#f9e986" stroke="#472032" strokeWidth="2" />
        <ellipse cx="12" cy="-10" rx="7" ry="6" fill="#f9e986" stroke="#472032" strokeWidth="2" />
        <ellipse cx="-3" cy="-12" rx="2" ry="4" fill="#1a1029" />
        <ellipse cx="14" cy="-10" rx="2" ry="4" fill="#1a1029" />
        <circle cx="22" cy="0" r="1.8" fill="#3e2440" />
        <path d="M27 10 Q 40 16 44 9 M 40 16 L 48 18" stroke="#ff355a" strokeWidth="2.7" strokeLinecap="round" fill="none" />
        <path d="M-12 -20 L-8 -27 L-2 -20 M 4 -20 L10 -28 L16 -19" fill={color} stroke="#461c3c" strokeWidth="1" />
      </g>
    </g>
  );
}

function SnakeArtDefs() {
  return (
    <defs>
      <linearGradient id="snk-gold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#fff8ac" />
        <stop offset="23%" stopColor="#f4bc3f" />
        <stop offset="50%" stopColor="#a35b17" />
        <stop offset="74%" stopColor="#fbe379" />
        <stop offset="100%" stopColor="#b55d0d" />
      </linearGradient>
      <linearGradient id="snk-snake-0" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ffb85e" />
        <stop offset="48%" stopColor="#fa4c22" />
        <stop offset="100%" stopColor="#a70c30" />
      </linearGradient>
      <linearGradient id="snk-snake-1" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#f1a7ff" />
        <stop offset="45%" stopColor="#a94ce8" />
        <stop offset="100%" stopColor="#4d268f" />
      </linearGradient>
      <linearGradient id="snk-snake-2" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#c9ff63" />
        <stop offset="50%" stopColor="#1bd56f" />
        <stop offset="100%" stopColor="#00766c" />
      </linearGradient>
      <linearGradient id="snk-snake-3" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#87e9ff" />
        <stop offset="50%" stopColor="#19a0ed" />
        <stop offset="100%" stopColor="#1851a3" />
      </linearGradient>
      <linearGradient id="snk-snake-temp">
        <stop offset="0%" stopColor="#ff82e0" />
        <stop offset="100%" stopColor="#e33f6c" />
      </linearGradient>
    </defs>
  );
}

function SnakeBoard({ game, onTileClick, selectTarget, emote, tokenSkin }) {
  const size = game.size;
  const { columns, rows } = boardDimensions(size);
  const map = SNAKE_MAPS[size];
  const playersByPos = new Map();
  game.players.forEach((p) => playersByPos.set(p.pos, (playersByPos.get(p.pos) || []).concat(p.id)));
  return (
    <div className={`snk-board ${size === 100 ? 'snk-board-100' : ''}`} style={{ '--board-columns': columns, '--board-rows': rows }} aria-label={`${size} tiles Snakes and Ladders board`}>
      {Array.from({ length: size }, (_, i) => i + 1).map((num) => {
        const { x, y } = cellCoordinates(num, size);
        const members = playersByPos.get(num) || [];
        const isTrap = game.traps.some((t) => t.tile === num);
        const valid = selectTarget === 'drop' && !cardEligibility(game, currentPlayer(game).id, 'drop', num);
        return (
          <button
            type="button"
            key={num}
            className={`snk-cell ${(x + y) % 2 === 0 ? 'snk-cell-light' : 'snk-cell-dark'} ${num === size ? 'snk-finish-cell' : ''} ${isTrap ? 'snk-trapped-cell' : ''} ${valid ? 'snk-selectable' : ''}`}
            style={{ left: `${x * 100 / columns}%`, top: `${y * 100 / rows}%`, width: `${100 / columns}%`, height: `${100 / rows}%` }}
            onClick={() => onTileClick?.(num)}
            disabled={selectTarget !== 'drop'}
            aria-label={`Tile ${num}${isTrap ? ' temporary trap' : ''}`}
          >
            <span className="snk-tile-num">{num}</span>
            {num === size ? <span className="snk-flag">👑</span> : null}
            {isTrap ? <span className="snk-trap-icon">⚠️</span> : null}
            {members.length > 1 ? <span className="snk-stack-count">{members.length}</span> : null}
          </button>
        );
      })}
      <svg className="snk-board-art" viewBox={`0 0 ${columns * 100} ${rows * 100}`} preserveAspectRatio="none" aria-hidden="true">
        <SnakeArtDefs />
        {map.ladders.map((l, i) => <Ladder key={i} {...l} size={size} index={i} />)}
        {map.snakes.map((s, i) => <SnakeCurve key={i} {...s} size={size} index={i} />)}
        {game.traps.map((t, i) => <SnakeCurve key={`trap${t.tile}`} from={t.tile} to={Math.max(1, t.tile - t.drop)} size={size} index={i} temporary />)}
      </svg>
      {game.moveEffect && (
        <div className={`snk-board-event snk-board-event-${game.moveEffect.kind}`}>
          {game.moveEffect.kind === 'ladder' ? '🪜 LADDER BOOST!' : game.moveEffect.kind === 'blocked' ? '🛡️ SHIELD SAVED!' : '🐍 SNAKE ATTACK!'}
        </div>
      )}
      {game.players.map((p, i) => {
        const c = coordCenter(p.pos, size);
        const overlapping = (playersByPos.get(p.pos) || []).indexOf(p.id);
        const offsets = [[0, 0], [-12, -10], [12, 10], [11, -10]];
        const o = offsets[overlapping] || [0, 0];
        const isTraveling = game.phase === 'moving' && currentPlayer(game).id === p.id;
        const isHiddenByFlight = game.moveEffect?.kind !== 'blocked' && !!game.moveEffect && currentPlayer(game).id === p.id;
        return (
          <div
            key={`${p.id}-${isTraveling ? p.pos : 'rest'}`}
            className={`snk-token ${currentPlayer(game).id === p.id ? 'snk-token-current' : ''} ${isTraveling ? 'snk-token-moving' : ''} ${tokenSkin === 'royal-token' ? 'snk-royal' : ''} ${isHiddenByFlight ? 'snk-token-hidden-by-flight' : ''}`}
            style={{ left: `calc(${c.x}% + ${o[0]}px)`, top: `calc(${c.y}% + ${o[1]}px)`, '--pawn-color': COLOR_HEX[p.color], zIndex: 30 + i }}
            title={`${p.name}: ${p.pos}`}
          >
            <span className="snk-pawn-ground" /><span className="snk-pawn-base" /><span className="snk-pawn-neck" /><span className="snk-pawn-head" />
            {tokenSkin === 'royal-token' ? <span className="snk-crown">♛</span> : null}
            {p.shields > 0 ? <span className="snk-shield-dot">🛡</span> : null}
            {emote?.playerId === p.id ? <span className="snk-emote-bubble">{emote.emoji}</span> : null}
          </div>
        );
      })}
      {game.moveEffect && game.moveEffect.kind !== 'blocked' && (() => {
        const from = coordCenter(game.moveEffect.from, size);
        const to = coordCenter(game.moveEffect.to, size);
        const p = currentPlayer(game);
        return (
          <>
            <svg className="snk-flight-trail" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={`M${from.x} ${from.y} Q ${(from.x + to.x) / 2 + 9} ${(from.y + to.y) / 2 - 9} ${to.x} ${to.y}`} fill="none" stroke={game.moveEffect.kind === 'ladder' ? '#fff287' : '#ff73d9'} strokeWidth="1.5" strokeDasharray="2 3" strokeLinecap="round" />
            </svg>
            <div
              className={`snk-token snk-token-flight ${game.moveEffect.kind === 'ladder' ? 'snk-flight-up' : 'snk-flight-down'}`}
              style={{ '--pawn-color': COLOR_HEX[p.color], '--flight-start-x': `${from.x}%`, '--flight-start-y': `${from.y}%`, '--flight-end-x': `${to.x}%`, '--flight-end-y': `${to.y}%` }}
            >
              <span className="snk-pawn-ground" /><span className="snk-pawn-base" /><span className="snk-pawn-neck" /><span className="snk-pawn-head" />
            </div>
          </>
        );
      })()}
    </div>
  );
}

function CoinBadge({ icon, children }) {
  return <span className="snk-top-pill"><span>{icon}</span> {children}</span>;
}

export default function SnakeGame({onExit}) {
  return <BoardGameEntry game="snake" onExit={onExit} SnakeBoard={SnakeBoard}>
    <PracticeSnakeGame onExit={onExit} />
  </BoardGameEntry>;
}

function PracticeSnakeGame({ onExit }) {
  const inviteCode = new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('room') || '';
  const [stage, setStage] = useState('lobby');
  const [mode, setMode] = useState('matchmaking');
  const [liveMode,setLiveMode]=useState(null);
  const [count, setCount] = useState(2);
  const [size, setSize] = useState(100);
  const [seconds, setSeconds] = useState(12);
  const [exact, setExact] = useState(false);
  const [entryCoins, setEntryCoins] = useState(10);
  const [activeEntry, setActiveEntry] = useState(0);
  const feeConfig = usePracticeFee('snake',count);
  const [activeFee, setActiveFee] = useState(0);
  const activeFeeRef=useRef(0);
  const startGuard=useRef(false);
  const [starting,setStarting]=useState(false);
  const [roomAction, setRoomAction] = useState(inviteCode ? 'join' : 'create');
  const [roomInput, setRoomInput] = useState(inviteCode.toUpperCase());
  const [roomCode, setRoomCode] = useState('');
  const [displayName, setDisplayName] = useState('Player');
  const [profile, setProfile] = useState(loadProfile);
  const profileRef=useRef(profile);
  const [modal, setModal] = useState(null);
  const [spinResult, setSpinResult] = useState('');
  const [spinning, setSpinning] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [game, setGame] = useState(null);
  const gameRef = useRef(null);
  const [clock, setClock] = useState(Date.now());
  const [targetMode, setTargetMode] = useState(null);
  const [meId, setMeId] = useState('blue');
  const [reaction, setReaction] = useState(null);
  const [moment, setMoment] = useState(null);
  const [revengeVotes, setRevengeVotes] = useState([]);
  const [revengeQueued, setRevengeQueued] = useState(false);
  const momentTimer = useRef(null);
  const socketRef = useRef(null);
  const lifecycle = useRef(0);
  const rolling = useRef(false);
  const awarded = useRef(false);
  const activeEntryRef = useRef(0);
  const reactionTimer = useRef(null);

  useEffect(() => {
    const handleWalletSync = (ev) => {
      const bal = ev?.detail?.balance;
      if (Number.isFinite(Number(bal))) {
        const next={...profileRef.current,coins:Number(bal)};profileRef.current=next;setProfile(next);
        try{localStorage.setItem(PROFILE_KEY,JSON.stringify(next));}catch{}
      }
    };
    window.addEventListener('wallet:updated', handleWalletSync);
    return () => window.removeEventListener('wallet:updated', handleWalletSync);
  }, []);

  function commitProfile(updater, walletDelta = 0, reason = 'game') {
    const fresh=normalizeMissions({...profileRef.current,coins:getWalletBalance(profileRef.current.coins)});
    const next=typeof updater==='function'?updater(fresh):updater;
    profileRef.current=next;setProfile(next);
    try{localStorage.setItem(PROFILE_KEY,JSON.stringify(next));}catch{}
    if(next.coins!==fresh.coins)setWalletBalance(next.coins);
  }

  function missionProgress(id) {
    commitProfile((p) => ({
      ...p,
      missions: { ...p.missions, [id]: Math.min(id === 'matches' ? 2 : 1, (p.missions[id] || 0) + 1) },
    }));
  }

  function claimMission(id) {
    const mission = DAILY_MISSIONS.find((m) => m.id === id);
    if (!mission) return;
    let rewardAmount = 0;
    commitProfile((p) => {
      if ((p.missions[id] || 0) < mission.need || p.missionClaimed.includes(id)) return p;
      rewardAmount = mission.coins;
      snakeSound.reward();
      return { ...p, coins: p.coins + mission.coins, missionClaimed: [...p.missionClaimed, id] };
    }, rewardAmount, `mission:${id}`);
  }

  function showMoment(text) {
    setMoment(text);
    snakeSound.near();
    if (momentTimer.current) clearTimeout(momentTimer.current);
    momentTimer.current = setTimeout(() => setMoment(null), 1150);
  }

  function checkMoment(g) {
    if (!g) return;
    const effect = g.moveEffect;
    if (effect?.kind === 'blocked') {
      showMoment('🛡️ AMAZING SHIELD SAVE!');
      return;
    }
    if (effect) return;
    const p = currentPlayer(g);
    if (SNAKE_MAPS[g.size].snakes.some((v) => Math.abs(v.from - p.pos) === 1)) {
      showMoment('✨ YOU AVOIDED THE SNAKE!');
    }
  }

  function putGame(newGame) {
    const value = typeof newGame === 'function' ? newGame(gameRef.current) : newGame;
    gameRef.current = value;
    setGame(value);
    return value;
  }

  function destroySocket() {
    lifecycle.current++;
    rolling.current = false;
    setTargetMode(null);
    if (socketRef.current) {
      const sock = socketRef.current;
      socketRef.current = null;
      sock.onclose = sock.onerror = sock.onmessage = null;
      try { sock.close(); } catch {}
    }
  }

  function goLobby() {
    snakeSound.stopAmbient();
    setMusicOn(false);
    destroySocket();
    setError('');
    setNotice('');
    setStage('lobby');
    putGame(null);
    setRoomCode('');
  }

  useEffect(() => () => {
    lifecycle.current++;
    if (socketRef.current) socketRef.current.close();
    if (reactionTimer.current) clearTimeout(reactionTimer.current);
    if (momentTimer.current) clearTimeout(momentTimer.current);
  }, []);

  function toggleMusic() {
    snakeSound.unlock();
    const next = !musicOn;
    setMusicOn(next);
    if (next) snakeSound.playAmbient();
    else snakeSound.stopAmbient();
  }

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next);
    snakeSound.setEnabled(next);
    if (!next) {
      snakeSound.stopAmbient();
      setMusicOn(false);
    }
  }

  function react(emoji, id = meId) {
    const reactionNow = { emoji, playerId: id, at: Date.now() };
    setReaction(reactionNow);
    if (reactionTimer.current) clearTimeout(reactionTimer.current);
    reactionTimer.current = setTimeout(() => setReaction(null), 1600);
    snakeSound.emoji();
  }

  function send(message) {
    if (socketRef.current?.readyState === 1) socketRef.current.send(JSON.stringify(message));
  }

  async function startOffline() {
    if(startGuard.current)return;
    let fee=0;
    if(mode==='bots'&&entryCoins>0){
      startGuard.current=true;setStarting(true);
      try{fee=await feeConfig.fresh();if(fee!==feeConfig.rate){setError('Fee updated. Review the new amount and start again.');setStage('lobby');return;}}catch(e){setError(e.message);return;}finally{startGuard.current=false;setStarting(false);}
    }
    const currentBal = getWalletBalance(profile.coins);
    const stake = mode === 'bots' ? entryCoins : 0;
    if (stake > currentBal) {
      setError(`You need ₹${stake} to enter. Choose free play or check your wallet.`);
      return;
    }
    snakeSound.unlock();
    destroySocket();
    if (stake > 0) {
      commitProfile((p) => ({ ...p, coins: currentBal - stake }), -stake, 'entry');
    } else {
      commitProfile((p) => ({ ...p, coins: currentBal }));
    }
    activeFeeRef.current=fee;setActiveFee(fee);
    activeEntryRef.current = stake;
    setActiveEntry(stake);
    const names = SNAKE_COLORS.slice(0, count).map((c, i) => (mode === 'bots' ? (i === 0 ? 'You' : computerName(i+1)) : `Player ${i + 1}`));
    const created = createSnakeGame({ count, size, exactFinish: exact, turnSeconds: seconds, names });
    putGame(created);
    setMeId('blue');
    setError('');
    setStage('playing');
    awarded.current = false;
    setRevengeQueued(false);
    setRevengeVotes([]);
  }

  function onServer(message) {
    if (message.type === 'snake-rematch-votes') {
      setRevengeVotes(message.votes || []);
      setRevengeQueued((message.votes || []).includes(meId));
      return;
    }
    if (message.type === 'snake-created') {
      setRoomCode(message.code);
      setStage('waiting');
      return;
    }
    if (message.type === 'snake-waiting') {
      if (message.code) setRoomCode(message.code);
      setStage('waiting');
      setNotice(`${message.joined}/${message.needed} real players connected`);
      return;
    }
    if (message.type === 'snake-started' || message.type === 'snake-state') {
      const old = gameRef.current;
      if (message.meId) setMeId(message.meId);
      if (message.code) setRoomCode(message.code);
      putGame(message.game);
      if (message.type === 'snake-started') {
        awarded.current = false;
        setRevengeVotes([]);
        setRevengeQueued(false);
        missionProgress('friends');
      }
      if (message.game.moveEffect && JSON.stringify(message.game.moveEffect) !== JSON.stringify(old?.moveEffect)) checkMoment(message.game);
      setStage('playing');
      setError('');
      setNotice('');
      if (message.game.phase === 'rolling' && old?.phase !== 'rolling') snakeSound.roll();
      if (old && message.game.phase === 'moving' && currentPlayer(message.game).pos !== old.players.find((p) => p.id === currentPlayer(message.game).id)?.pos) {
        snakeSound.step();
      }
      if (message.game.moveEffect && JSON.stringify(message.game.moveEffect) !== JSON.stringify(old?.moveEffect)) {
        const kind = message.game.moveEffect.kind;
        snakeSound[kind === 'blocked' ? 'shield' : kind === 'ladder' ? 'ladder' : 'snake']();
      }
      return;
    }
    if (message.type === 'snake-reaction') {
      react(message.emoji, message.playerId);
      return;
    }
    if (message.type === 'snake-error') {
      setError(message.message || 'Could not open the room.');
      return;
    }
    if (message.type === 'snake-closed') {
      setError('A player disconnected. The room is closed.');
      setStage('lobby');
      destroySocket();
    }
  }

  function startOnline() {
    snakeSound.unlock();
    destroySocket();
    setError('');
    setNotice('Connecting to the server…');
    if (roomAction === 'join' && !/^SNK[A-Z0-9]{3}$/.test(roomInput.trim().toUpperCase())) {
      setError('Enter a 6-character room code, like SNK482.');
      return;
    }
    setStage('waiting');
    try {
      const socket = new WebSocket(getSocketUrl());
      socketRef.current = socket;
      socket.onopen = () => socket.send(JSON.stringify(roomAction === 'create'
        ? { type: 'snake-create', count, size, exact, seconds, name: displayName }
        : { type: 'snake-join', code: roomInput.trim().toUpperCase(), name: displayName }));
      socket.onmessage = (event) => {
        try { onServer(JSON.parse(event.data)); } catch {}
      };
      socket.onerror = () => {
        setError('Could not reach the server.');
      };
      socket.onclose = () => {
        if (socketRef.current !== socket) return;
        socketRef.current = null;
        setStage((s) => (s === 'playing' || s === 'waiting' ? 'lobby' : s));
        setError('Connection lost.');
      };
    } catch {
      setStage('lobby');
      setError('Online play is unavailable in this browser.');
    }
  }

  async function rollDice(automatic = false) {
    const g = gameRef.current;
    if (stage !== 'playing' || !g || g.phase !== 'ready') return;
    if (mode === 'online') {
      if (currentPlayer(g).id !== meId && !automatic) return;
      send({ type: 'snake-roll' });
      return;
    }
    const player = currentPlayer(g);
    if (mode === 'bots' && player.id !== 'blue' && !automatic) return;
    if (rolling.current) return;
    rolling.current = true;
    const ticket = lifecycle.current;
    setTargetMode(null);
    snakeSound.roll();
    putGame((v) => ({ ...v, phase: 'rolling', moveEffect: null }));
    await delay(400);
    if (lifecycle.current !== ticket) return;
    const roll = diceFair();
    const started = beginDice({ ...gameRef.current, phase: 'ready' }, roll);
    putGame(started.game);
    await delay(230);
    if (lifecycle.current !== ticket) return;
    if (!started.tripleSix) {
      for (const tile of started.steps) {
        putGame((v) => stepTo(v, tile));
        snakeSound.step();
        await delay(g.size === 60 ? 235 : 205);
        if (lifecycle.current !== ticket) return;
      }
      const landed = resolveLanding(gameRef.current);
      putGame(landed);
      checkMoment(landed);
      const kind = landed.moveEffect?.kind;
      if (kind) snakeSound[kind === 'blocked' ? 'shield' : kind === 'ladder' ? 'ladder' : 'snake']();
    }
    if (lifecycle.current !== ticket) return;
    await delay(gameRef.current.moveEffect ? 740 : 270);
    if (lifecycle.current !== ticket) return;
    if (gameRef.current.phase !== 'finished') {
      const expired = Date.now() >= gameRef.current.matchDeadline;
      putGame(expired ? expireMatch(gameRef.current) : nextTurn(gameRef.current, Date.now(), { forfeit: started.tripleSix }));
    }
    rolling.current = false;
  }

  useEffect(() => {
    if (stage !== 'playing' || !game) return;
    const interval = setInterval(() => {
      const now = Date.now();
      setClock(now);
      const g = gameRef.current;
      if (!g || g.phase === 'finished' || mode === 'online') return;
      if (now >= g.matchDeadline && g.phase === 'ready' && !rolling.current) {
        putGame(expireMatch(g));
        return;
      }
      if (now >= g.turnDeadline && g.phase === 'ready' && !rolling.current) rollDice(true);
    }, 175);
    return () => clearInterval(interval);
  }, [stage, mode, game]);

  useEffect(() => {
    if (stage !== 'playing' || mode !== 'bots' || !game || game.phase !== 'ready' || currentPlayer(game).id === 'blue') return;
    const ticket = lifecycle.current;
    const timer = setTimeout(() => {
      if (lifecycle.current !== ticket || rolling.current) return;
      const latest = gameRef.current;
      if (!latest || latest.phase !== 'ready') return;
      const tactic = chooseBotCard(latest);
      if (tactic) {
        try {
          putGame(applyCard(latest, currentPlayer(latest).id, tactic.type, tactic.target));
          snakeSound.card();
        } catch {}
      }
      setTimeout(() => {
        if (lifecycle.current === ticket) rollDice(true);
      }, 320);
    }, 650);
    return () => clearTimeout(timer);
  }, [stage, mode, game?.currentIndex, game?.phase, game?.turnNumber, game?.cardUsedThisTurn]);

  useEffect(() => {
    if (!game || game.phase !== 'finished' || awarded.current) return;
    awarded.current = true;
    snakeSound.win();
    if (mode !== 'local') missionProgress('matches');
    if (mode === 'bots') {
      const win = game.resultReason !== 'tie' && game.winnerIds.includes('blue');
      const stake = activeEntryRef.current;
      const payout = stake > 0 && win ? practicePot(stake, game.count, activeFeeRef.current/100).prize : 0;
      const refund = stake > 0 && game.resultReason === 'tie' ? stake : 0;
      const baseReward = stake === 0 && win ? 50 : 0;
      const nextChain = win ? (profile.winChain || 0) + 1 : 0;
      const chainBonus = win && nextChain === 2 ? 30 : win && nextChain === 3 ? 60 : 0;
      const totalGain = payout + refund + baseReward + chainBonus;

      commitProfile((p) => ({
        ...p,
        coins: p.coins + totalGain,
        winChain: nextChain,
        bestWinChain: Math.max(p.bestWinChain || 0, nextChain),
      }), totalGain, win ? 'win' : 'match-end');
    }
  }, [game?.phase, game?.winnerIds, mode]);

  const canAct = !!game && game.phase === 'ready' && (
    mode === 'local' ||
    (mode === 'bots' && currentPlayer(game).id === 'blue') ||
    (mode === 'online' && currentPlayer(game).id === meId)
  );

  function chooseCard(type) {
    if (!canAct || !game) return;
    const id = currentPlayer(game).id;
    const invalid = cardEligibility(game, id, type, undefined);
    if (invalid && type === 'shield') {
      setError(invalid);
      return;
    }
    if (!game.players.find((p) => p.id === id)?.cards[type] || game.cardUsedThisTurn) {
      setError('You cannot use a card this turn.');
      return;
    }
    setError('');
    if (type === 'shield') {
      performCard(type);
      return;
    }
    setTargetMode((old) => (old === type ? null : type));
  }

  function performCard(type, target) {
    const g = gameRef.current;
    if (!g) return;
    const playerId = currentPlayer(g).id;
    const invalid = cardEligibility(g, playerId, type, target);
    if (invalid) {
      setError(invalid);
      return;
    }
    setTargetMode(null);
    setError('');
    snakeSound.card();
    if (mode === 'online') send({ type: 'snake-card', card: type, target });
    else putGame(applyCard(g, playerId, type, target));
    if (type === 'swap' && (mode === 'bots' || (mode === 'online' && playerId === meId))) {
      missionProgress('swap');
    }
  }

  function requestRematch() {
    snakeSound.unlock();
    if (mode === 'online') {
      send({ type: 'snake-rematch' });
      setRevengeQueued(true);
      setNotice('Rematch request sent.');
    } else {
      startOffline();
    }
  }

  function emojiClick(e) {
    if (!game) return;
    const id = mode === 'online' ? meId : currentPlayer(game).id;
    if (mode === 'online') send({ type: 'snake-reaction', emoji: e });
    react(e, id);
  }

  function claimStreak() {
    const today = dateKey();
    if (profile.lastClaim === today) {
      setSpinResult('You already claimed today’s reward.');
      return;
    }
    const current = profile.lastClaim === dayBefore() ? Math.min(profile.streak + 1, 7) : 1;
    const reward = 15 + 5 * current;
    commitProfile((p) => ({ ...p, coins: p.coins + reward, streak: current, lastClaim: today }), reward, 'streak');
    setSpinResult(`🔥 Day ${current} streak! +₹${reward}`);
  }

  function spinWheel() {
    if (spinning) return;
    const today = dateKey();
    if (profile.lastSpin === today) {
      setSpinResult('You already used today’s free spin.');
      return;
    }
    snakeSound.roll();
    setSpinning(true);
    setSpinResult('🎡 Spinning the wheel…');
    const index = diceFair() - 1;
    const outcomes = [{ coins: 20 }, { coins: 40 }, { coins: 60 }, { coins: 90 }, { unlock: 'cyber' }, { unlock: 'jungle' }];
    const won = outcomes[index];
    setTimeout(() => {
      const gained = won.coins || 0;
      commitProfile((p) => ({
        ...p,
        lastSpin: today,
        coins: p.coins + gained,
        unlocked: won.unlock ? [...new Set([...p.unlocked, won.unlock])] : p.unlocked,
      }), gained, 'spin');
      setSpinning(false);
      setSpinResult(won.unlock ? `🎁 ${won.unlock.toUpperCase()} skin unlocked!` : `🎁 +₹${won.coins}!`);
    }, 1100);
  }

  function buyOrEquip(item) {
    const unlocked = profile.unlocked.includes(item.id);
    if (!unlocked && profile.coins < item.cost) {
      setError('Your balance is too low.');
      return;
    }
    const cost = unlocked ? 0 : item.cost;
    commitProfile((p) => ({
      ...p,
      coins: p.coins - cost,
      unlocked: unlocked ? p.unlocked : [...p.unlocked, item.id],
      [item.type]: item.id,
    }), -cost, `skin:${item.id}`);
    setError('');
    snakeSound.card();
  }

  function inviteLink() {
    const url = new URL(location.href);
    url.searchParams.set('game', 'snakes');
    url.searchParams.set('room', roomCode);
    return url.toString();
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteLink());
      setNotice('Invite link copied!');
    } catch {
      setNotice(`Room code: ${roomCode}`);
    }
  }

  function shareWhatsapp() {
    const url = `https://wa.me/?text=${encodeURIComponent(`🐍 Join my Snakes and Ladders game! Room: ${roomCode}\n${inviteLink()}`)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  if(liveMode)return <BoardLive game="snake" count={count} size={size} mode={liveMode} SnakeBoard={SnakeBoard} onBack={()=>setLiveMode(null)}/>;
  if (stage === 'lobby') {
    return (
      <div className="snk-page snk-lobby-page">
        <header className="snk-topbar snk-photo-topbar">
          <button className="snk-back" onClick={onExit} aria-label="Back to Home">❮</button>
          <div className="snk-brand"><span>🎲 SNAKES AND LADDERS</span> <b>BATTLE</b></div>
          <div className="snk-lobby-top-actions">
            <CoinBadge icon="₹">{profile.coins}</CoinBadge>
            <button className="snk-lobby-mute" onClick={toggleSound} title={soundOn ? 'Mute game sounds' : 'Enable game sounds'} aria-label="Toggle sound">{soundOn ? '🔊' : '🔇'}</button>
          </div>
        </header>
        <main className="snk-lobby-shell">
          <div className="snk-lobby-heading">
            <span className="snk-eyebrow">✨ THE MAGIC BOARD ADVENTURE ✨</span>
            <h1>SNAKES <span>AND</span> LADDERS <em>BATTLE</em></h1>
            <p>FANTASY 3D EDITION • PLAY WITH BOTS OR FRIENDS</p>
          </div>
          <div className="snk-photo-hero">
            <img src={HERO_IMG} alt="Fantasy game characters, magical snakes, ladders and dice" />
            <div className="snk-photo-hero-shine" aria-hidden="true" />
          </div>
          <div className="snk-quick-picks">
            <button className={mode === 'bots' ? 'on' : ''} onClick={() => { snakeSound.tap(); setMode('bots'); }}>🎲 PLAY WITH BOTS <span>🤖</span></button>
            <button className={mode === 'local' ? 'on' : ''} onClick={() => { snakeSound.tap(); setMode('local'); }}>👥 PASS & PLAY</button>
          </div>
          <div className="snk-lobby-rewards">
            <button className="snk-small-action" onClick={() => { setModal('rewards'); setSpinResult(''); }}>🔥 Daily Streak <b>{profile.streak}/7</b></button>
            <button className="snk-small-action" onClick={() => { setModal('rewards'); setSpinResult(''); }}>🎡 Free Spin</button>
            <button className="snk-small-action" onClick={() => setModal('shop')}>✨ Skins Shop</button>
            <button className="snk-small-action" onClick={() => setModal('missions')}>🎯 Daily Missions</button>
          </div>
          <section className="snk-config-card">
            <div className="snk-sect-title">CHOOSE YOUR BATTLE</div>
            <div className="snk-mode-grid">
              {[['matchmaking','🌐','Play Online'],['friends','👥','Online Friends'],['bots', '🤖', 'Practice Bots'], ['local', '👥', 'Pass & Play']].map(([value, icon, name]) => (
                <button key={value} className={`snk-mode-tile ${mode === value ? 'chosen' : ''}`} onClick={() => { snakeSound.tap(); setMode(value); }}>
                  <span>{icon}</span><strong>{name}</strong>
                </button>
              ))}
            </div>
            <div className="snk-config-grid">
              <div><span className="snk-setting-label">PLAYERS</span><div className="snk-toggle-row">{[2, 3, 4].map((n) => <button key={n} className={count === n ? 'selected' : ''} onClick={() => { snakeSound.tap(); setCount(n); }}>{n}</button>)}</div></div>
              <div><span className="snk-setting-label">BOARD</span><div className="snk-toggle-row">{[60, 100].map((n) => <button key={n} className={size === n ? 'selected' : ''} onClick={() => { snakeSound.tap(); setSize(n); }}>{n}</button>)}</div></div>
              <div><span className="snk-setting-label">TURN TIMER</span><div className="snk-toggle-row">{[10, 12].map((n) => <button key={n} className={seconds === n ? 'selected' : ''} onClick={() => { snakeSound.tap(); setSeconds(n); }}>{n}s</button>)}</div></div>
              <div><span className="snk-setting-label">FINISH RULE</span><div className="snk-toggle-row">{[[false, 'Cross'], [true, 'Exact']].map(([v, label]) => <button key={label} className={exact === v ? 'selected' : ''} onClick={() => { snakeSound.tap(); setExact(v); }}>{label}</button>)}</div></div>
            </div>
            {mode === 'online' ? (
              <div className="snk-private-box">
                <div className="snk-toggle-row snk-private-toggle">
                  <button className={roomAction === 'create' ? 'selected' : ''} onClick={() => setRoomAction('create')}>Create Room</button>
                  <button className={roomAction === 'join' ? 'selected' : ''} onClick={() => setRoomAction('join')}>Join Room</button>
                </div>
                <label className="snk-setting-label" htmlFor="snk-name">YOUR NAME</label>
                <input id="snk-name" maxLength={20} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Player" />
                {roomAction === 'join' ? (
                  <>
                    <label className="snk-setting-label" htmlFor="snk-code">6-CHAR ROOM CODE</label>
                    <input id="snk-code" maxLength={6} value={roomInput} onChange={(e) => setRoomInput(e.target.value.toUpperCase())} placeholder="SNK482" />
                  </>
                ) : null}
              </div>
            ) : null}
            {mode === 'bots' ? (
              <section className="snk-fee-card" aria-label="Virtual coin match entry and payout">{feeConfig.error&&<p role="status">{feeConfig.error}</p>}
                <div className="snk-fee-header"><b>MATCH ENTRY (₹)</b><span>Practice fee: {entryCoins===0?0:feeConfig.rate??"…"}%</span></div>
                <div className="snk-entry-options" role="group" aria-label="Choose entry amount">
                  {ENTRY_OPTIONS.map((n) => (
                    <button key={n} type="button" className={entryCoins === n ? 'selected' : ''} onClick={() => { snakeSound.tap(); setEntryCoins(n); }}>
                      {n === 0 ? 'FREE' : `₹${n}`}
                    </button>
                  ))}
                </div>
                <div className="snk-pot-grid">
                  <div><small>Total pot</small><strong>₹{practicePot(entryCoins, count, (feeConfig.rate??10)/100).gross}</strong></div>
                  <div><small>Platform fee</small><strong>₹{practicePot(entryCoins, count, (feeConfig.rate??10)/100).fee}</strong></div>
                  <div><small>Winner gets</small><strong>₹{practicePot(entryCoins, count, (feeConfig.rate??10)/100).prize}</strong></div>
                </div>
                <p>You pay the entry amount when the match starts. The winner gets the prize after the game fee. A tie returns your entry amount.</p>
              </section>
            ) : (
              <p className="snk-fee-note">{mode === 'local' ? 'Pass & Play: no entry fee.' : 'Online rooms: free play. Matchmaking fills empty seats with disclosed CPU players after 15 seconds. Online board uses 12s turns and cross finish.'}</p>
            )}
            <button className="snk-play-button snk-photo-play" disabled={starting||(mode==='bots'&&entryCoins>0&&feeConfig.rate==null)} onClick={['matchmaking','friends'].includes(mode)?()=>setLiveMode(mode==='matchmaking'?'online':'friends'):startOffline}>
              {mode==='matchmaking'?'🌐 OPEN ONLINE LOBBY':mode==='friends'?'👥 OPEN FRIENDS LOBBY':mode==='bots'?'🎲 START BOT BATTLE':'🎲 START WITH FRIENDS'}
            </button>
            {error ? <div className="snk-error" role="alert">{error}</div> : null}
          </section>
          <div className="snk-lobby-info">
            <div><img src={SHIELD_IMG} alt="" /><b>SHIELD</b><small>Block a snake</small></div>
            <div><img src={SWAP_IMG} alt="" /><b>SWAP</b><small>Position exchange</small></div>
            <div><img src={DROP_IMG} alt="" /><b>TRAP</b><small>Trap another player</small></div>
          </div>
          <p className="snk-rules-note">Use each card once. Roll a six for another turn. A third six in a row ends your turn. After three minutes, the player on the highest tile wins. If the leaders share a tile, the match is a draw.</p>
          <nav className="snk-home-nav" aria-label="Game features">
            <button className="selected" onClick={() => { snakeSound.tap(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>🏠<span>Home</span></button>
            <button onClick={() => { snakeSound.tap(); setModal('missions'); }}>🎯<span>Missions</span></button>
            <button onClick={() => { snakeSound.tap(); setModal('rewards'); }}>🎡<span>Free Spin</span></button>
            <button onClick={() => { snakeSound.tap(); setModal('shop'); }}>✨<span>Collection</span></button>
          </nav>
        </main>
        {modal ? (
          <div className="snk-modal-backdrop" onClick={() => { setModal(null); setError(''); }}>
            <div className="snk-modal-box" onClick={(e) => e.stopPropagation()}>
              <button className="snk-modal-close" onClick={() => setModal(null)}>✕</button>
              {modal === 'missions' ? (
                <>
                  <h2>🎯 DAILY MISSIONS</h2>
                  <p>Missions reset every day.</p>
                  {DAILY_MISSIONS.map((m) => {
                    const progress = profile.missionsDate === dateKey() ? (profile.missions[m.id] || 0) : 0;
                    const claimed = (profile.missionClaimed || []).includes(m.id);
                    return (
                      <div className="snk-shop-row" key={m.id}>
                        <span>{m.icon} {m.label}<small style={{ display: 'block', opacity: 0.8 }}>{progress}/{m.need} · +{m.coins}</small></span>
                        <button disabled={claimed || progress < m.need} onClick={() => claimMission(m.id)}>
                          {claimed ? 'Claimed' : progress >= m.need ? 'CLAIM' : `🔒 ${progress}/${m.need}`}
                        </button>
                      </div>
                    );
                  })}
                </>
              ) : modal === 'rewards' ? (
                <>
                  <h2>🔥 DAILY REWARDS</h2>
                  <p>Build a 7-day streak and get one free spin each day.</p>
                  <div className={`snk-spin-wheel ${spinning ? 'spinning' : ''}`} aria-hidden="true"><span>🎁</span></div>
                  <div className="snk-reward-pair">
                    <button onClick={claimStreak} disabled={profile.lastClaim === dateKey()}>🎁 Claim Day {Math.min(profile.streak + 1, 7)}</button>
                    <button onClick={spinWheel} disabled={spinning || profile.lastSpin === dateKey()}>🎡 Spin Once</button>
                  </div>
                  {spinResult ? <p className="snk-reward-result">{spinResult}</p> : null}
                </>
              ) : (
                <>
                  <h2>✨ SKINS SHOP</h2>
                  <p>Unlock a skin and choose it to use it.</p>
                  {SHOP_ITEMS.map((item) => (
                    <div className="snk-shop-row" key={item.id}>
                      <span>{item.emoji} {item.label}</span>
                      <button onClick={() => buyOrEquip(item)} disabled={profile[item.type] === item.id}>
                        {profile[item.type] === item.id ? 'Equipped' : profile.unlocked.includes(item.id) ? 'Equip' : `₹${item.cost}`}
                      </button>
                    </div>
                  ))}
                  {error ? <p className="snk-error">{error}</p> : null}
                </>
              )}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  if (stage === 'waiting') {
    return (
      <div className="snk-page snk-waiting-page">
        <div className="snk-wait-card">
          <div className="snk-wait-icon">🐍</div>
          <h1>PRIVATE BATTLE ROOM</h1>
          <p>{notice || 'Connecting…'}</p>
          {roomCode ? (
            <>
              <div className="snk-room-code">{roomCode}</div>
              <p>Send the code to your friends. The game starts when everyone joins.</p>
              <div className="snk-wait-actions">
                <button onClick={copyInvite}>📋 Copy Invite</button>
                <button onClick={shareWhatsapp}>🟢 WhatsApp</button>
              </div>
            </>
          ) : null}
          {error ? <div className="snk-error">{error}</div> : null}
          <button className="snk-text-button" onClick={goLobby}>← Cancel</button>
        </div>
      </div>
    );
  }

  if (!game) return null;
  const active = currentPlayer(game);
  const secsLeft = Math.max(0, Math.ceil((game.turnDeadline - clock) / 1000));
  const matchLeft = Math.max(0, Math.ceil((game.matchDeadline - clock) / 1000));
  const remainingPercent = Math.max(0, Math.min(100, (game.turnDeadline - clock) / (game.turnSeconds * 10)));
  const sorted = matchRanks(game);
  const myTurn = canAct;
  const finished = game.phase === 'finished';

  return (
    <div className={`snk-page snk-match-page snk-skin-${profile.skin}`}>
      <header className="snk-match-top">
        <button className="snk-match-exit" onClick={goLobby}>← EXIT</button>
        <span className="snk-match-brand">👑 SNAKES AND LADDERS <b>BATTLE</b></span>
        <div className="snk-match-toolbar">
          <button type="button" className="snk-music-toggle" title={musicOn ? 'Mute music' : 'Play music'} onClick={toggleMusic}>{musicOn ? '♫ ON' : '♫ OFF'}</button>
          <button type="button" className="snk-music-toggle" title={soundOn ? 'Mute effects' : 'Enable effects'} onClick={toggleSound}>{soundOn ? '🔊' : '🔇'}</button>
          <span className="snk-match-ticker">⏱ {Math.floor(matchLeft / 60)}:{String(matchLeft % 60).padStart(2, '0')}</span>
        </div>
      </header>
      <main className="snk-match-shell">
        <div className="snk-race-banner">
          <span>✨</span>
          <div className="snk-race-emblem">🏆 <strong>RACE TO {game.size}!</strong><small>THE MAGIC BOARD SHOWDOWN</small></div>
          <span>✨</span>
        </div>
        <div className="snk-player-strip">
          {game.players.map((p) => (
            <div key={p.id} className={`snk-player-chip ${active.id === p.id ? 'active' : ''}`} style={{ '--seat-color': COLOR_HEX[p.color] }}>
              <span className="snk-player-avatar snk-photo-avatar" style={{ '--avatar-color': COLOR_HEX[p.color] }}>
                <img src={AVATARS[p.color]} alt="" />
              </span>
              <div className="snk-player-meta">
                <strong>{p.name}</strong>
              <span><i className="snk-color-key" style={{ '--seat-color': COLOR_HEX[p.color] }} /> {p.color.toUpperCase()} · Tile {p.pos} {p.shields ? '🛡' : ''}</span>
              </div>
              {active.id === p.id ? <span className="snk-active-dot" /> : null}
            </div>
          ))}
        </div>
        <div className={`snk-board-frame snk-photo-board-frame ${game.size === 60 ? 'snk-board-frame-60' : ''}`}>
          <div className="snk-board-header">
            <span>👑 FINISH {size}</span>
            <span className={isSuddenDeath(game) ? 'snk-sudden' : ''}>{isSuddenDeath(game) ? '⚡ SUDDEN DEATH' : '✨ ENCHANTED BOARD'}</span>
            <span>⚔️ {game.count} PLAYERS</span>
          </div>
          <SnakeBoard game={game} onTileClick={(tile) => targetMode === 'drop' && performCard('drop', tile)} selectTarget={targetMode} emote={reaction} tokenSkin={profile.tokenSkin} />
          <div className="snk-board-caption"><span>🪜 Ladders up</span><span>🐍 Snakes down</span><span>🛡️ Shields block</span></div>
        </div>
        {moment ? <div className="snk-lucky-moment" role="status">{moment}</div> : null}
        {isSuddenDeath(game) ? <div className="snk-danger-warning">⚡ FINAL STRETCH • SNAKES & SWAP DANGER • DICE FAIR</div> : null}
        <div className="snk-status-row">
          <div className="snk-timer-ring" style={{ background: `conic-gradient(${secsLeft <= 3 ? '#f24d6a' : '#66eac7'} ${remainingPercent}%, #324056 0)` }}>
            <span>{secsLeft}</span>
          </div>
          <div className="snk-live-status" aria-live="polite">
            <strong>{active.name}’s turn</strong>
            <p>{game.event}</p>
          </div>
        </div>
        {targetMode === 'swap' && myTurn ? (
          <div className="snk-target-chooser">
            <b>🔄 Who do you want to swap with?</b>
            <div>{game.players.filter((p) => p.id !== active.id).map((p) => <button key={p.id} onClick={() => performCard('swap', p.id)}>{p.name} · {p.pos}</button>)}</div>
            <button className="snk-text-button" onClick={() => setTargetMode(null)}>Cancel</button>
          </div>
        ) : null}
        {targetMode === 'drop' && myTurn ? (
          <div className="snk-target-chooser">
            <b>🐍 Tap an empty tile on the board</b>
            <span>The trap lasts for two rounds.</span>
            <button className="snk-text-button" onClick={() => setTargetMode(null)}>Cancel</button>
          </div>
        ) : null}
        <div className="snk-card-row snk-photo-card-row">
          {Object.entries(CARD_INFO).map(([type, info]) => {
            const remaining = active.cards[type];
            const disabled = !myTurn || !remaining || game.cardUsedThisTurn;
            return (
              <button key={type} className={`snk-power-card ${targetMode === type ? 'selected' : ''} ${disabled ? 'disabled' : ''}`} disabled={disabled} onClick={() => chooseCard(type)}>
                <img className="snk-card-illustration" src={cardImg(type)} alt="" />
                <strong>{info.name}</strong>
                <small>{remaining ? '1 left' : 'Used'}</small>
              </button>
            );
          })}
        </div>
        <div className="snk-bottom-controls">
          <div className={`snk-dice-face ${profile.diceSkin === 'neon-dice' ? 'neon' : ''} ${game.phase === 'rolling' ? 'is-rolling' : ''}`}>
            <span className="snk-dice-halo" />
            <img src={diceImg(game.lastDice || 1)} alt={`Dice ${game.lastDice || 1}`} />
          </div>
          <button className="snk-roll-button" disabled={!myTurn || !!targetMode || finished} onClick={() => rollDice(false)}>
            {myTurn ? (targetMode ? 'SELECT TARGET' : game.phase === 'ready' ? '🎲 ROLL DICE' : 'MOVING…') : (game.phase === 'ready' ? 'OPPONENT TURN' : 'WAITING…')}
          </button>
        </div>
        <div className="snk-reaction-bar">
          <span>QUICK REACTIONS</span>
          {REACTIONS.map((emoji) => <button key={emoji} onClick={() => emojiClick(emoji)}>{emoji}</button>)}
        </div>
        <p className="snk-match-footer">
          {mode === 'bots' && activeEntry > 0
            ? `Pot ${practicePot(activeEntry, game.count, activeFee/100).gross} · fee ${practicePot(activeEntry, game.count, activeFee/100).fee} (${activeFee}%) · winner ${practicePot(activeEntry, game.count, activeFee/100).prize}`
            : 'Free match · No house fee'} · 3-minute cap
        </p>
        {error ? <div className="snk-error" role="alert">{error}</div> : null}
      </main>
      {finished ? (
        <div className="snk-result-backdrop">
          <div className="snk-confetti">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>
          <div className="snk-result-card">
            {game.resultReason !== 'tie' && game.winnerIds.includes('blue')
              ? <img className="snk-result-photo" src={WINNER_BANNER_IMG} alt="Winner celebration illustration" />
              : <div className="snk-result-cup">{game.resultReason === 'tie' ? '🤝' : '🏆'}</div>}
            <h2>{game.resultReason === 'tie' ? 'MATCH DRAW!' : 'BATTLE WINNER!'}</h2>
            <p>{game.event}</p>
            <div className="snk-result-ranks snk-photo-ranks">
              {sorted.map((p) => (
                <div key={p.id}>
                  <span className="snk-rank-player">
                    <span className="snk-rank-medal">{p.rank === 1 ? '🥇' : p.rank === 2 ? '🥈' : p.rank === 3 ? '🥉' : '🏅'}</span>
                    <img src={AVATARS[p.color]} alt="" />
                    <span>{p.name}</span>
                  </span>
                  <b>{p.pos} / {game.size}</b>
                </div>
              ))}
            </div>
            {mode === 'bots' && activeEntry > 0 ? (
              <div className="snk-virtual-prize">
                Pool {practicePot(activeEntry, game.count, activeFee/100).gross} · {activeFee}% fee {practicePot(activeEntry, game.count, activeFee/100).fee} · Payout {practicePot(activeEntry, game.count, activeFee/100).prize}{' '}
                {game.resultReason === 'tie' ? '· Draw: entry refunded' : game.winnerIds.includes('blue') ? '· Prize added to your wallet' : '· Entry amount paid'}
              </div>
            ) : null}
            {mode === 'bots' && activeEntry === 0 && game.resultReason !== 'tie' && game.winnerIds.includes('blue') ? (
              <div className="snk-virtual-prize">+50 win reward</div>
            ) : null}
            {mode === 'bots' ? (
              <div className="snk-win-chain">
                {profile.winChain >= 2 ? '🔥 ON FIRE! ' : '🔥 WIN STREAK: '}
                {profile.winChain || 0} {profile.winChain === 2 ? ' • +30 BONUS' : profile.winChain === 3 ? ' • +60 BONUS' : ''}
              </div>
            ) : null}
            <button className="snk-play-button snk-revenge-button snk-photo-revenge" disabled={mode === 'online' && revengeQueued} onClick={requestRematch}>
              {mode === 'online' ? (revengeQueued ? '⏳ WAITING FOR FRIENDS…' : '⚔️ BADLA LO / REMATCH') : '⚔️ BADLA LO / REMATCH'}
            </button>
            {mode === 'online' ? <small>Same players & same room {roomCode} · Rematch votes: {revengeVotes.length}/{game.count}</small> : <small>Same players • New match instantly</small>}
            {error ? <p className="snk-error" role="alert">{error}</p> : null}
            <button className="snk-text-button" onClick={goLobby}>Back to Home</button>
            <button className="snk-result-share" onClick={() => {
              const text = `🐍 Snakes and Ladders! ${game.event} | ${sorted.map((p) => `${p.name}: ${p.pos}`).join(', ')}`;
              navigator.clipboard?.writeText(text).then(() => setNotice('Result copied!')).catch(() => setNotice(text));
            }}>Share Result</button>
            {notice ? <small>{notice}</small> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
