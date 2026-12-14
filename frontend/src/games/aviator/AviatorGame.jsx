import {api,readCashState} from '../../practice.js';
import {flightPrize} from './aviatorEngine';
import React, { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { aviatorReducer, formatCredits, K_PER_MS, liveMultiplier, makeInitialState } from './aviatorEngine.js';
import useAviatorSound from './useAviatorSound.js';
import { getSocket } from '../../socket.js';
import spinnerUrl from './assets/images/round-spinner.png';
import planeUrl from './assets/images/plane-red.png';
import logoUrl from './assets/images/aviator-logo.png';
import './AviatorGame.css';

function multColor(v) {
  return v >= 10 ? 'purple' : v >= 2 ? 'pink' : 'blue';
}

function SoundIcon({ muted = false }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      {muted ? (
        <path d="m16 9 5 6m0-6-5 6" />
      ) : (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18 5.5a9 9 0 0 1 0 13" />
        </>
      )}
    </svg>
  );
}

const LOBBY_DISPLAY_BASE = 813;

const flightColors = ['#20699a', '#542597', '#e23f59', '#28b879'];
function flightColorBand(multiplier) {
  if (multiplier >= 15) return 3;
  if (multiplier >= 10) return 2;
  return multiplier >= 2 ? 1 : 0;
}

function desktopRayPath(seconds) {
  const step = Math.PI / 10;
  const offset = seconds * Math.PI / 15;
  const edge = (angle) => {
    const x = 86 + 1000 * Math.cos(angle);
    const y = 357 + 1000 * Math.sin(angle);
    return x.toFixed(2) + ' ' + y.toFixed(2);
  };
  const wedges = [];
  for (let i = 0; i < 20; i++) {
    const start = offset + i * step;
    wedges.push('M86 357 L' + edge(start) + ' L' + edge(start + step / 2) + ' Z');
  }
  return wedges.join(' ');
}

// The trail and the airplane share a clock and a single quadratic arc.
const takeoffSamples = [0, .205, .41, .585, .73, .845, .925, .98, 1];
function takeoffProgress(seconds) {
  if (seconds >= 8) return 1;
  const t = Math.max(0, seconds);
  const i = Math.floor(t), u = t - i;
  const samples = takeoffSamples;
  const left = samples[i], right = samples[i + 1];
  const fromSlope = i === 0 ? samples[1] : (right - samples[i - 1]) / 2;
  const toSlope = i === 7 ? 0 : (samples[i + 2] - left) / 2;
  return left + (right - left) * u * u * (3 - 2 * u)
    + fromSlope * u * (1 - u) ** 2 - toSlope * u * u * (1 - u);
}

// Takeoff follows continuous elapsed time between server updates.
const CLIMB_HEIGHT = 250;
const CRUISE_WAVE_UNITS = 132;
const HALF_WAVE_MS = 4000;

// Attachment point on the rear skid of the 150 × 74 plane sprite.
const TAIL_X = 10 / 150;
const TAIL_Y = 66 / 74;
const tailOrigin = `${TAIL_X * 100}% ${TAIL_Y * 100}%`;

function drawFlight(elapsedMs, image, lines, fill, maxTravel) {
  const doublingMs = Math.LN2 / K_PER_MS;
  const progress = Math.min(1, Math.max(0, elapsedMs / doublingMs));
  // Start with positive lift and settle gently into the first crest at 2x.
  const lift = 1 - (1 - progress) ** 3;
  const advance = 1 - (1 - progress) ** 2;
  const cruiseMs = Math.max(0, elapsedMs - doublingMs);
  const dip = (1 - Math.cos(Math.PI * cruiseMs / HALF_WAVE_MS)) / 2;
  const dx = maxTravel * (advance + 0.10 * dip);
  const height = CLIMB_HEIGHT * lift - CRUISE_WAVE_UNITS * dip;
  const x = 86 + dx;
  const y = 357 - height;
  const path = `M86 357 Q${86 + dx * 0.5} 357 ${x} ${y}`;
  for (const line of lines) line.setAttribute('d', path);
  fill.setAttribute('d', `${path} L${x} 357 Z`);
  image.style.left = `${x / 9}%`;
  image.style.top = `${y / 4.1}%`;
  // Nose tilts up as the climb steepens; tiny tilt with the wave.
  image.style.transform = `translate(${-TAIL_X * 100}%, ${-TAIL_Y * 100}%) rotate(${dip}deg)`;
}

function flyAway(image, finish) {
  const startX = parseFloat(image.style.left);
  const distanceX = (130 - startX) * image.parentElement.clientWidth / 100;
  const distanceY = -(130 - startX) * 0.45 * image.parentElement.clientHeight / 100;
  const pose = image.style.transform;
  const origin = performance.now();
  let frame;
  function advance(now) {
    const progress = Math.min(1, Math.max(0, (now - origin) / 420));
    const distance = progress * (0.55 + 0.45 * progress);
    image.style.transform = `translate3d(${distanceX * distance}px, ${distanceY * distance}px, 0) ${pose}`;
    if (progress < 1) frame = requestAnimationFrame(advance);
    else finish();
  }
  advance(origin);
  return () => cancelAnimationFrame(frame);
}

// Blade bounds in the 150 x 74 side-view sprite. The nose hub stays on the fuselage.
const bladeMask = 'M128 8H146V31H131L128 25Z M133 42H146V66H133Z';

function FlightArtwork({ flying, crashed, startedAt, clockRef }) {
  const plane = useRef(null);
  const wasFlying = useRef(false);
  const [departed, setDeparted] = useState(false);
  const trail = useRef(null);
  const fill = useRef(null);
  useLayoutEffect(() => {
    const image = plane.current;
    if (crashed) {
      // A viewer joining after the result should see only the final multiplier.
      if (wasFlying.current && image) return flyAway(image, () => setDeparted(true));
      setDeparted(true);
      return;
    }
    const lines = trail.current.children;
    const area = fill.current;
    // Keep the nose in frame, including on narrow phones and after rotation.
    let travel;
    const measure = () => {
      const width = image.parentElement.clientWidth || 1;
      const nose = 900 * image.offsetWidth * (1 - TAIL_X) / width;
      travel = Math.max(0, Math.min(667, (900 - 86 - nose - 12) / 1.10));
    };
    measure();
    const draw = (elapsedMs) => drawFlight(elapsedMs, image, lines, area, travel);
    wasFlying.current = flying;
    image.style.visibility = 'visible';
    if (!flying) {
      draw(0);
      return;
    }
    let frame;
    function animate() {
      draw(readClock(clockRef) - startedAt);
      frame = requestAnimationFrame(animate);
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(image.parentElement);
    animate();
    return () => { observer?.disconnect(); cancelAnimationFrame(frame); };
  }, [flying, crashed, startedAt, clockRef]);

  return (
    <>
      {!crashed && <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 1, pointerEvents: 'none' }} viewBox="0 0 900 410" preserveAspectRatio="none" aria-hidden="true">
        <path ref={fill} fill="url(#avTrailRed)" />
        <g ref={trail} fill="none" strokeLinecap="round">
          <path stroke="#fa1042" strokeWidth="12" opacity=".24" />
          <path stroke="#ff144c" strokeWidth="6" />
        </g>
      </svg>}
      {!(crashed && departed) && <div ref={plane} className="av-plane" aria-hidden="true"
        style={{ animation: 'none', transition: 'none', transformOrigin: tailOrigin, zIndex: 2, filter: 'none', willChange: 'transform', aspectRatio: '150 / 74' }}>
        <svg viewBox="0 0 150 74" style={{ width: '100%', height: '100%', display: 'block' }}>
        <defs>
          <clipPath id="av-propeller-blades"><path d={bladeMask} /></clipPath>
          <clipPath id="av-propeller-body">
            <path clipRule="evenodd" d={`M0 0H150V74H0Z ${bladeMask}`} />
          </clipPath>
        </defs>
        <image href={planeUrl} width="150" height="74" clipPath="url(#av-propeller-body)" />
        <g transform="translate(135 36.5) rotate(-9)">
          <g>
            {(flying || crashed) && (
              <animateTransform attributeName="transform" type="scale" dur="0.34s" repeatCount="indefinite"
                values="1 1;1 .707;1 0;1 -.707;1 -1;1 -.707;1 0;1 .707;1 1" />
            )}
            <g transform="rotate(9) translate(-135 -36.5)">
              <image href={planeUrl} width="150" height="74" clipPath="url(#av-propeller-blades)" />
            </g>
          </g>
        </g>
        </svg>
      </div>}
    </>
  );
}

function RoundSpinner() {
  const icon = useRef(null);
  useLayoutEffect(() => {
    const image = icon.current;
    const start = performance.now();
    let frame;
    function spin(now) {
      const degrees = ((now - start) % 1400) * 360 / 1400;
      image.style.transform = `rotate(${degrees}deg)`;
      frame = requestAnimationFrame(spin);
    }
    spin(start);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <img ref={icon} className="av-wait-spinner" src={spinnerUrl} alt=""
    style={{ display: 'block', transformOrigin: '50% 50%', willChange: 'transform', transition: 'none' }} />;
}

// Reads the synced server clock without waiting for a React re-render.
function readClock(clockRef) {
  const anchor = clockRef?.current;
  return anchor ? anchor.server + Math.max(0, performance.now() - anchor.local) : Date.now();
}

// Writes the live multiplier (or live payout) straight to the DOM on every
// animation frame. React state only updates every 40 ms and server packets
// arrive even less often, so rendering through React would look jumpy at high
// multipliers. kind: 'mult' -> "2.47", 'money' -> formatted credits of scale × M.
function LiveMultiplier({ phase, phaseStarted, multiplier, clockRef, kind = 'mult', scale = 1 }) {
  const el = useRef(null);
  useLayoutEffect(() => {
    const node = el.current;
    if (!node) return undefined;
    const round = { phase, phaseStarted, multiplier };
    let last = '';
    const render = () => {
      const m = liveMultiplier(round, readClock(clockRef));
      const text = kind === 'money' ? formatCredits(scale * m) : m.toFixed(2);
      if (text !== last) { node.textContent = text; last = text; }
    };
    render();
    if (phase !== 'flying') return undefined;
    let frame;
    const loop = () => { render(); frame = requestAnimationFrame(loop); };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [phase, phaseStarted, multiplier, clockRef, kind, scale]);
  return <span ref={el} />;
}

function FlightStage({ state, timeLeft, syncedNow, clockRef }) {
  const [desktop, setDesktop] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(min-width: 761px)').matches
  );
  useEffect(() => {
    const media = window.matchMedia('(min-width: 761px)');
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const flying = state.phase === 'flying';
  const crashed = state.phase === 'crashed';
  const waitDuration = state.phaseEnds - state.phaseStarted;
  const waitFraction = waitDuration > 0 ? Math.min(1, Math.max(0, timeLeft * 1000 / waitDuration)) : 0;
  const elapsed = flying ? Math.max(0, (syncedNow - (state.phaseStarted || syncedNow)) / 1000) : 0;
  return (
    <section className={`av-arena ${flying ? 'av-arena-flying' : ''}`} aria-label="Live animated flight chart">
      <div className="av-arena-heading">
        <span className="av-fun-badge">LIVE MODE</span>
        <span className="av-demo-chip">₹ BALANCE SYNCED</span>
      </div>
      <div className="av-plot">
        <svg viewBox="0 0 900 410" preserveAspectRatio="none" className="av-chart" aria-hidden="true">
          <defs>
            <linearGradient id="avTrailRed" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ff1148" stopOpacity=".68" />
              <stop offset="1" stopColor="#ff1148" stopOpacity=".06" />
            </linearGradient>
            {flightColors.map((color, index) => (
              <radialGradient key={color} id={`avFlightTint${index}`} cx="50%" cy="50%" r="49%">
                <stop offset="0" stopColor={color} stopOpacity=".90" />
                <stop offset=".38" stopColor={color} stopOpacity=".48" />
                <stop offset=".70" stopColor={color} stopOpacity=".15" />
                <stop offset="1" stopColor={color} stopOpacity="0" />
              </radialGradient>
            ))}
          </defs>
          {desktop && flying && (
            <g className="av-takeoff-reveal" aria-hidden="true">
              <rect width="900" height="410" fill="#000000" />
              <path d={desktopRayPath(elapsed)} fill="#0c0c0c" />
            </g>
          )}
          <g opacity={flying ? Math.min(1, Math.max(0, elapsed - 0.10) / 0.90) : 0}>
            {flightColors.map((color, index) => (
              <rect key={color} width="900" height="410" fill={`url(#avFlightTint${index})`}
                style={{ opacity: index === flightColorBand(state.multiplier) ? 1 : 0,
                  transition: 'opacity 650ms ease-in-out' }} />
            ))}
          </g>
          <line x1="72" y1="28" x2="72" y2="361" stroke="#315666" strokeWidth="2" opacity=".5" />
          <line x1="72" y1="361" x2="884" y2="361" stroke="#315666" strokeWidth="2" opacity=".55" />
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
            <circle key={`x-${i}`} cx={87 + i * 87} cy="382" r="4.4" fill="#f5f7f9" />
          ))}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <circle key={`y-${i}`} cx="47" cy={345 - i * 43} r="4.4" fill="#27aaff" />
          ))}
        </svg>
        <FlightArtwork key={state.roundId} flying={flying} crashed={crashed} startedAt={state.phaseStarted} clockRef={clockRef} />
        {state.phase === 'waiting' && (
          <div className="av-center-state av-ready">
            <RoundSpinner />
            <div className="av-ready-title">WAITING FOR NEXT ROUND</div>
            <div className="av-progress" role="progressbar" aria-label="Time until takeoff"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(waitFraction * 100)}
              aria-valuetext={`${Math.ceil(timeLeft)} seconds remaining`}
              style={{ width: 'min(190px, 60%)', height: 6, background: '#344b75', border: 0 }}>
              <span style={{ width: '100%', transformOrigin: 'left center',
                transform: `scaleX(${waitFraction})`, transition: 'transform 80ms linear',
                background: '#ff3059' }} />
            </div>
          </div>
        )}
        {flying && (
          <div className="av-center-state av-multiplier av-takeoff-reveal">
            <strong>
              <LiveMultiplier phase={state.phase} phaseStarted={state.phaseStarted}
                multiplier={state.multiplier} clockRef={clockRef} />
              <span>x</span>
            </strong>
          </div>
        )}
        {crashed && (
          <div className="av-center-state av-crashed">
            <span>FLEW AWAY!</span>
            <strong>{state.multiplier.toFixed(2)}x</strong>
          </div>
        )}
        <div className="av-plot-footer">
          <span>● ROUND #{state.roundId}</span>
          <span>{flying ? '● FLIGHT ACTIVE' : crashed ? '● ROUND OVER' : '● BETTING OPEN'}</span>
        </div>
      </div>
    </section>
  );
}

function parseAutoTarget(text) {
  const normalized = text.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{0,2})?$/.test(normalized)) return null;
  const value = Number(normalized);
  return value >= 1.01 && value <= 100 ? value : null;
}

function BetPanel({ cashMode, connected, panel, phase, phaseStarted, multiplier, onAction, play, getNow, clockRef }) {
  const [targetDraft, setTargetDraft] = useState(null);
  const [showTargetError, setShowTargetError] = useState(false);
  const targetText = targetDraft ?? String(panel.autoTarget);
  const target = parseAutoTarget(targetText);

  function commitTarget() {
    if (targetDraft === null) return;
    if (target === null) {
      setShowTargetError(true);
      return;
    }
    onAction({ type: 'SET_AUTO_TARGET', id: panel.id, value: target });
    setTargetDraft(null);
    setShowTargetError(false);
  }

  const [amountInput, setAmountInput] = useState(String(panel.amount));
  useEffect(() => {
    setAmountInput(String(panel.amount));
  }, [panel.amount]);

  const locked = panel.status === 'queued' || panel.status === 'active';
  const active = panel.status === 'active' && phase === 'flying';
  const queued = panel.status === 'queued';
  const cashed = panel.status === 'cashed';
  const lost = panel.status === 'lost';
  const actionLabel = queued
    ? (cashMode?'BET ACCEPTED':'CANCEL')
    : active
      ? 'CASH OUT'
      : cashed
        ? 'CASHED OUT'
        : lost && phase === 'crashed'
          ? 'LOST'
          : phase === 'flying' || phase === 'crashed'
            ? (cashMode?'WAIT FOR NEXT ROUND':'BET NEXT ROUND')
            : 'BET';
  const actionDetail = queued
    ? `Round #${panel.forRound}`
    : active
      ? `₹${formatCredits(flightPrize(panel.amount,multiplier,panel.feePercent))}`
      : cashed
        ? `₹${formatCredits(panel.paid)}`
        : lost && phase === 'crashed'
          ? 'Wait for next round'
          : `₹${formatCredits(panel.amount)}`;
  const disabled = (cashMode && (queued || (!active && phase!=='waiting'))) || !connected || cashed || (lost && phase === 'crashed') ||
    (panel.autoMode && !queued && !active && target === null);

  function clickAction() {
    if (disabled) return;
    if (panel.autoMode && !queued && !active) commitTarget();
    // Read the clock at the exact moment of the click (not the 40 ms-old React value),
    // so the cash-out multiplier matches what the player saw.
    onAction({ type: queued ? (cashMode?'BET ACCEPTED':'CANCEL') : active ? 'CASH_OUT' : 'PLACE', id: panel.id, target, now: getNow() });
    if (!queued && !active) play('tap');
  }

  return (
    <section className={`av-bet-panel ${active ? 'av-active-bet' : ''}`} aria-label={`Bet panel ${panel.id + 1}`}>
      <div className="av-bet-top">
        <span className="av-bet-number">0{panel.id + 1}</span>
        <div className="av-bet-tabs">
          <button type="button" disabled={cashMode && locked} className={!panel.autoMode ? 'av-tab-selected' : ''} onClick={() => onAction({ type: 'SET_AUTO_MODE', id: panel.id, enabled: false })}>Bet</button>
          <button type="button" disabled={cashMode && locked} className={panel.autoMode ? 'av-tab-selected' : ''} onClick={() => onAction({ type: 'SET_AUTO_MODE', id: panel.id, enabled: true })}>Auto</button>
        </div>
        <span className="av-panel-id">PANEL {panel.id + 1}</span>
      </div>
      <div className="av-bet-controls">
        <div className="av-stake-area">
          <div className="av-stake-input">
            <button aria-label="Decrease bet" disabled={locked} onClick={() => onAction({ type: 'SET_AMOUNT', id: panel.id, amount: Math.max(1, panel.amount - 10) })}>−</button>
            <input
              aria-label={`Panel ${panel.id + 1} bet amount`}
              type="number"
              min="1"
              max="10000"
              step="1"
              inputMode="decimal"
              disabled={locked}
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                const v = Number(e.target.value);
                if (v >= 1 && v <= 10000) onAction({ type: 'SET_AMOUNT', id: panel.id, amount: v });
              }}
              onBlur={() => setAmountInput(String(panel.amount))}
            />
            <button aria-label="Increase bet" disabled={locked} onClick={() => onAction({ type: 'SET_AMOUNT', id: panel.id, amount: Math.min(10000, panel.amount + 10) })}>+</button>
          </div>
          <div className="av-quick-amounts">
            {[20, 50, 100, 500].map((n) => (
              <button key={n} type="button" disabled={locked} onClick={() => onAction({ type: 'SET_AMOUNT', id: panel.id, amount: n })}>
                {n.toLocaleString('en-IN')}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          className={`av-primary-bet ${active ? 'av-button-cash' : queued ? 'av-button-cancel' : cashed ? 'av-button-done' : lost && phase === 'crashed' ? 'av-button-lost' : 'av-button-bet'}`}
          disabled={disabled}
          onClick={clickAction}
        >
          <span>{connected ? actionLabel : 'SYNCING…'}</span>
          <small>
            {active && connected
              ? <>₹<LiveMultiplier phase={phase} phaseStarted={phaseStarted} multiplier={multiplier}
                  clockRef={clockRef} kind="money" scale={panel.amount} /></>
              : actionDetail}
          </small>
        </button>
      </div>
      {panel.autoMode && (
        <div className="av-auto-options">
          <label>
            Auto cash out{' '}
            <input
              aria-label={`Panel ${panel.id + 1} auto cashout multiplier`}
              type="text"
              inputMode="decimal"
              disabled={cashMode && locked} value={targetText}
              aria-invalid={showTargetError && target === null}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => {
                setTargetDraft(e.currentTarget.value);
                setShowTargetError(false);
              }}
              onBlur={commitTarget}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
            x
          </label>
          <label className="av-repeat">
            <input
              type="checkbox"
              checked={panel.autoRepeat}
              onChange={(e) => onAction({ type: 'SET_AUTO_REPEAT', id: panel.id, enabled: e.target.checked })}
            />{' '}
            Repeat next rounds
          </label>
            {showTargetError && target === null && (
              <small role="alert">Enter 1.01–100 with up to 2 decimal places.</small>
            )}
        </div>
      )}
      <div className="av-bet-foot">
        <span className={`av-dot ${active ? 'green' : queued ? 'amber' : ''}`} />
        {active ? 'Flight active — cash out before crash' : queued ? (cashMode?'Entry confirmed':'Queued and refundable until flight starts') : cashed ? `Won at ${panel.exitMult?.toFixed(2)}x` : lost ? 'This round has ended' : 'Synced with lobby wallet'}
      </div>
    </section>
  );
}

function DemoBetList({ state }) {
  const [tab, setTab] = useState('all');
  const rows =
    tab === 'all'
      ? state.records.slice(0, 8)
      : tab === 'my'
        ? state.records
        : [...state.records].filter((r) => r.result === 'cashout').sort((a, b) => b.paid - a.paid).slice(0, 8);

  return (
    <section className="av-list-panel">
      <div className="av-list-header">
        <h3>YOUR BET HISTORY</h3>
        <span className="av-list-count">{state.records.length} personal records</span>
      </div>
      <div className="av-list-tabs">
        {[['all', 'Recent'], ['my', 'My Bets'], ['top', 'Top Wins']].map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={tab === id ? 'selected' : ''}>
            {label}
          </button>
        ))}
      </div>
      <div className="av-table-wrap">
        <table>
          <thead>
            <tr>
              <th>User</th>
              <th>Bet</th>
              <th>X</th>
              <th>Cash out</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((r, i) => (
                <tr key={r.id || i}>
                  <td>
                    <span className="av-avatar-dot">●</span>
                    You
                  </td>
                  <td>₹{formatCredits(r.amount)}</td>
                  <td className={r.multiplier && r.paid > 0 ? 'av-win-x' : ''}>
                    {r.paid > 0 && r.multiplier ? `${r.multiplier.toFixed(2)}x` : '—'}
                  </td>
                  <td className={r.paid > 0 ? 'av-win-x' : ''}>{r.paid > 0 ? '₹' + formatCredits(r.paid) : '—'}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan="4" className="av-no-records">No rounds yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="av-table-note">{state.cashMode?'Your confirmed round results.':'Only your own bets are shown here.'}</p>
    </section>
  );
}

export default function AviatorGame({ cashMode=false,onExit, walletCoins, onWalletChange, initialDemoCredits = 1000 }) {
  const startingCoins = typeof walletCoins === 'number' ? walletCoins : initialDemoCredits;
  const [state, dispatch] = useReducer(aviatorReducer, startingCoins, (credits) => ({...makeInitialState(cashMode?0:credits),cashMode}));
  const [sharedConnected, setSharedConnected] = useState(false);
  const [sharedPlayers, setSharedPlayers] = useState(0);
  const { enabled, setEnabled, musicEnabled, setMusicEnabled, play, stop } = useAviatorSound();
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [histOpen, setHistOpen] = useState(false);
  useEffect(()=>{
    let live=true;
    const load=()=>api('/game-fees').then(r=>{if(live)dispatch({type:'FLIGHT_FEE',percent:r.flightFees?.aviator||0});}).catch(()=>{});
    {load();window.addEventListener('focus',load);const timer=setInterval(load,60000);return ()=>{live=false;clearInterval(timer);window.removeEventListener('focus',load);};}
  },[cashMode]);
  const lastPhase = useRef(state.phase);
  const flightHeard = useRef(null);
  const lastStatuses = useRef(state.bets.map((b) => b.status));
  const lastSyncedCredits = useRef(state.credits);
  const playedCountdown = useRef(-1);
  const clockAnchor = useRef(null);
  const [syncedNow, setSyncedNow] = useState(() => Date.now());
  const timeLeft = state.phase === 'waiting' ? Math.max(0, ((state.phaseEnds || syncedNow) - syncedNow) / 1000) : 0;
  const getNow = useCallback(() => readClock(clockAnchor), []);

  useEffect(() => {
    if (cashMode || typeof walletCoins !== 'number') return;
    if (walletCoins !== lastSyncedCredits.current) {
      lastSyncedCredits.current = walletCoins;
      dispatch({ type: 'SET_CREDITS', credits: walletCoins });
    }
  }, [walletCoins]);

  useEffect(() => {
    if (cashMode || state.credits === lastSyncedCredits.current) return;
    lastSyncedCredits.current = state.credits;
    if (typeof onWalletChange === 'function') {
      onWalletChange(state.credits);
    } else {
      try {
        const stored = JSON.parse(localStorage.getItem('user') || '{}');
        localStorage.setItem('user', JSON.stringify({ ...stored, coins: state.credits }));
        window.dispatchEvent(new Event('wallet:updated'));
      } catch {}
    }
  }, [state.credits, onWalletChange]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return undefined;

    const watch = () => socket.emit('aviator:live:watch');
    const onDisconnect = () => setSharedConnected(false);
    const onState = (round) => {
      if (!round?.streamId || !Number.isFinite(round.serverNow)) return;
      const previous = clockAnchor.current;
      const local = performance.now();
      if (previous && previous.stream === round.streamId && round.serverNow < previous.packet) return;
      const predicted = previous ? previous.server + local - previous.local : round.serverNow;
      // Keep the clock monotonic for small differences, but re-anchor if the local
      // prediction has drifted more than 250 ms ahead of the server (sleeping tab,
      // fast device clock). Without this, drift could only ever grow.
      const sameStream = previous && previous.stream === round.streamId;
      const server = sameStream && predicted - round.serverNow < 250
        ? Math.max(predicted, round.serverNow)
        : round.serverNow;
      clockAnchor.current = { server, local, packet: round.serverNow, stream: round.streamId };
      setSyncedNow(server);
      dispatch({ type: 'SYNC_SERVER', round });
      setSharedPlayers(Math.max(0, Math.trunc(Number(round.playersOnline) || 0)));
      setSharedConnected(true);
    };
    socket.on('connect', watch);
    socket.on('aviator:live:state', onState);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onDisconnect);
    if (socket.connected) watch();
    else socket.connect();

    return () => {
      if (socket.connected) socket.emit('aviator:live:leave');
      socket.off('connect', watch);
      socket.off('aviator:live:state', onState);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onDisconnect);
    };
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastTick = 0;

    const loop = (perfNow) => {
      if (perfNow - lastTick >= 40) {
        lastTick = perfNow;
        const anchor = clockAnchor.current;
        if (anchor) setSyncedNow(anchor.server + Math.max(0, perfNow - anchor.local));

      }
      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    const flightId = state.streamId + '/' + state.roundId;
    if (state.phase === 'flying') flightHeard.current = flightId;
    if (lastPhase.current === state.phase) return;
    if (state.phase === 'flying') {
      play('takeoff');
      play('engine');
      stop('ambient');
    }
    if (state.phase === 'crashed') {
      stop('engine');
      if (flightHeard.current === flightId && lastPhase.current === 'flying') play('crash');
      flightHeard.current = null;
      if (musicEnabled) play('ambient');
    }
    if (state.phase === 'waiting') {
      stop('engine');
      play('ready');
      if (musicEnabled) play('ambient');
    }
    lastPhase.current = state.phase;
  }, [state.phase, state.roundId, state.streamId, play, stop, musicEnabled]);

  useEffect(() => {
    const next = state.bets.map((b) => b.status);
    next.forEach((status, i) => {
      if (status === lastStatuses.current[i]) return;
      if (status === 'cashed') play('cashout');
      else if (status === 'queued') play('bet');
      else if (status === 'idle' && lastStatuses.current[i] === 'queued') play('cancel');
    });
    lastStatuses.current = next;
  }, [state.bets, play]);

  const secs = Math.ceil(timeLeft);
  useEffect(() => {
    if (state.phase !== 'waiting') {
      playedCountdown.current = -1;
      return;
    }
    if (secs > 0 && secs <= 3 && playedCountdown.current !== secs) {
      playedCountdown.current = secs;
      play('countdown');
    }
  }, [secs, state.phase, play]);

  const [cashReady,setCashReady]=useState(null);
  const [busy,setBusy]=useState([]);
  const pending=useRef(new Set());
  const request=useRef(0);
  const attempt=useRef(new Map());
  async function syncCash(){
    const seq=++request.current;
    try{
      const data=await readCashState();
      if(seq!==request.current)return;
      dispatch({type:'SYNC_SERVER',round:data.round});
      dispatch({type:'CASH_ACCOUNT',snapshot:data});
      setCashReady(data.round.roundId);
    }catch{
      if(seq===request.current)setCashReady(null);
    }
  }
  useEffect(()=>{
    if(!cashMode)return;
    let alive=true,timer;
    async function poll(){
      await syncCash();
      if(alive)timer=setTimeout(poll,1500);
    }
    const socket=getSocket();
    const visible=()=>{if(document.visibilityState==='visible')syncCash();};
    socket?.on('aviator:cash:changed',syncCash);
    window.addEventListener('focus',syncCash);
    document.addEventListener('visibilitychange',visible);
    poll();
    return ()=>{
      alive=false;
      request.current++;
      clearTimeout(timer);
      socket?.off('aviator:cash:changed',syncCash);
      window.removeEventListener('focus',syncCash);
      document.removeEventListener('visibilitychange',visible);
    };
  },[cashMode,sharedConnected,state.roundId,state.phase]);
  async function action(a){
    if(!cashMode||!['PLACE','CASH_OUT','CANCEL'].includes(a.type)){dispatch(a);return;}
    if(a.type==='CANCEL'||pending.current.has(a.id)||cashReady!==state.roundId)return;
    const panel=state.bets[a.id];
    pending.current.add(a.id);setBusy([...pending.current]);
    const payload={panel:a.id+1,roundId:state.roundId};
    try{
      if(a.type==='PLACE'){
        payload.stakePaise=Math.round(panel.amount*100);
        payload.autoTargetHundredths=panel.autoMode?Math.round((a.target??panel.autoTarget)*100):null;
        await api('/cash/aviator/bet',payload);
      } else await api('/cash/aviator/cashout',payload);
    }catch(e){dispatch({type:'CASH_NOTICE',message:e.message});}
    finally{
      await syncCash();
      pending.current.delete(a.id);setBusy([...pending.current]);
    }
  }
  useEffect(()=>{
    if(!cashMode||!sharedConnected||cashReady!==state.roundId||state.phase!=='waiting')return;
    for(const b of state.bets){
      if(!b.autoMode||!b.autoRepeat||b.status!=='idle'||attempt.current.get(b.id)===state.roundId)continue;
      attempt.current.set(b.id,state.roundId);
      action({type:'PLACE',id:b.id});
    }
  },[cashMode,sharedConnected,cashReady,state.roundId,state.phase,state.bets]);
  function toggleSound() {
    setEnabled((v) => !v);
  }
  function exitGame() {
    if (onExit) {
      onExit();
      return;
    }
    if (window.history.length > 1) window.history.back();
    else window.location.assign('/');
  }

  const recent = state.history.map((i) => i.mult);

  return (
    <div className="av-root">
      <style>{`
        .av-root .av-arena > .av-plot {
          background: #000 repeating-conic-gradient(from 0deg at 9.6% 87%, #000 0deg 9deg, #0c0c0c 9deg 18deg);
        }
        .av-root .av-arena-flying > .av-plot { background: #000; }
        .av-root .av-arena-flying > .av-plot::before {
          background: repeating-conic-gradient(#000 0deg 9deg, #0c0c0c 9deg 18deg);
        }
        .av-root .av-arena > .av-plot::after { background: none; }
        .av-root .av-header {display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:8px;}
        .av-root .av-header .av-brand img {max-width:100%;}
        .av-root .av-header .av-header-right {display:flex; align-items:center; gap:6px;}
        .av-root .av-header .av-demo-balance {display:flex; flex:none; flex-direction:row; align-items:baseline; gap:4px; white-space:nowrap;}
        .av-root .av-header .av-demo-balance small {display:inline; letter-spacing:0;}
        .av-root .av-header .av-menu {top:100%;}
        .av-root .av-menu .av-menu-sound {display:flex; align-items:center; gap:8px;}
        @keyframes av-takeoff-reveal { from { opacity: 0; } to { opacity: 1; } }
        @media (prefers-reduced-motion: no-preference) {
          .av-root .av-takeoff-reveal, .av-root .av-ready {
            animation: av-takeoff-reveal 180ms ease-out both;
          }
        }
        @media (max-width: 760px) {
          .av-root .av-auto-options {
            display: grid;
            grid-template-columns: max-content max-content;
            align-items: center;
            justify-content: space-between;
            gap: 4px;
            padding-inline: 6px;
          }
          .av-root .av-auto-options label { gap: 4px; font-size: 11px; }
          .av-root .av-auto-options input[inputmode="decimal"] {
            box-sizing: border-box;
            width: 50px;
            min-width: 0;
            height: 30px;
            padding: 2px 4px;
            font-size: 16px;
          }
          .av-root .av-repeat input { width: 15px; height: 15px; margin: 0; }
          .av-root .av-auto-options [role="alert"] { grid-column: 1 / -1; }
        }
        .av-root .av-wait-spinner { width: clamp(34px, 7vw, 64px); aspect-ratio: 1; object-fit: contain; flex: none; }
      `}</style>
      <div className="av-app">
        <header className="av-header">
          <div className="av-brand">
            <img src={logoUrl} alt="StarPlayers" />
          </div>
          <div className="av-header-right">
            <div className="av-demo-balance">
              <span>{formatCredits(state.credits)}</span>
              <small>INR</small>
            </div>
            <button type="button" className="av-menu-button" onClick={() => { play('tap'); setMenuOpen((v) => !v); }} aria-label="Game menu" aria-expanded={menuOpen} aria-controls={menuOpen ? "av-game-menu" : undefined}>☰</button>
          </div>
          {menuOpen && (
            <div className="av-menu" id="av-game-menu">
              <button type="button" className="av-menu-sound" aria-label="Sound effects" aria-pressed={enabled} onClick={toggleSound}>
                <SoundIcon muted={!enabled} /> Sound {enabled ? 'ON' : 'OFF'}
              </button>
              <button onClick={() => { setMenuOpen(false); setHelpOpen(true); }}>ⓘ How to play</button>
              <button onClick={() => { setMenuOpen(false); setHistOpen(true); }}>◷ Round history</button>
              <button onClick={() => { setMusicEnabled((v) => !v); }}>{musicEnabled ? '♫ Music: ON' : '♫ Music: OFF'}</button>
              <button onClick={exitGame}>← Back to lobby</button>
            </div>
          )}
        </header>
        <div className="av-body">
          <div className="av-main">
            <div className="av-history">
              <div className="av-history-scroll">
                {recent.map((m, i) => (
                  <span key={`${i}-${m}`} className={`av-h-chip av-chip-${multColor(m)}`}>{m.toFixed(2)}x</span>
                ))}
              </div>
              <button type="button" className="av-history-toggle" onClick={() => setHistOpen(true)} aria-label="See round history">◴ <span>▼</span></button>
            </div>
            {sharedConnected ? <FlightStage state={state} timeLeft={timeLeft} syncedNow={syncedNow} clockRef={clockAnchor} /> : <section className="av-arena av-plot"><div className="av-center-state av-ready-title" role="status">Connecting to live round…</div></section>}
            <div className="av-bet-grid">
              {state.bets.map((panel) => (
                <BetPanel cashMode={cashMode} connected={sharedConnected && (!cashMode || (cashReady===state.roundId && !busy.includes(panel.id)))} key={panel.id} panel={panel} phase={state.phase} phaseStarted={state.phaseStarted} multiplier={state.multiplier} onAction={action} play={play} getNow={getNow} clockRef={clockAnchor} />
              ))}
            </div>
            <DemoBetList state={state} />
          </div>
          <aside className="av-side">
            <div className="av-aside-card">
              <div className="av-aside-heading"><span className="av-pulse" /> SHARED LIVE FLIGHT <small>{sharedConnected ? `${LOBBY_DISPLAY_BASE + sharedPlayers} TOTAL` : 'CONNECTING'}</small></div>
              <div className="av-large-mult">
                <LiveMultiplier phase={state.phase} phaseStarted={state.phaseStarted}
                  multiplier={state.multiplier} clockRef={clockAnchor} />
                <small>x</small>
              </div>
              <p>{state.phase === 'flying' ? 'Plane is flying. Cash out before it flies away.' : state.phase === 'crashed' ? 'The plane has flown away.' : 'Place a bet before takeoff.'}</p>
            </div>
            <div className="av-aside-card av-stats">
              <div className="av-aside-heading">◷ RECENT ROUNDS</div>
              <div className="av-aside-chips">
                {recent.slice(0, 12).map((m, i) => (
                  <span key={i} className={`av-h-chip av-chip-${multColor(m)}`}>{m.toFixed(2)}x</span>
                ))}
              </div>
              <p>{state.history.length ? 'Recent shared round outcomes' : sharedConnected ? 'Waiting for the first shared result' : 'Connecting to shared rounds'}</p>
            </div>
            <div className="av-aside-card">
              <div className="av-aside-heading">✦ SESSION STATS</div>
              <div className="av-stat-row"><span>Completed rounds</span><b>{state.totalFlights}</b></div>
              {cashMode && state.lastPayout && <div className="av-stat-row"><span>Last payout</span><b>₹{formatCredits(state.lastPayout.deltaPaise/100)}</b></div>}
              <div className="av-stat-row"><span>Successful cash-outs</span><b>{state.totalWins}</b></div>
              <div className="av-stat-row"><span>Wallet balance</span><b>₹{formatCredits(state.credits)}</b></div>
              <button className="av-info-button" onClick={() => setHelpOpen(true)}>GAME RULES</button>
            </div>
          </aside>
        </div>
        <footer className="av-footer">
          <span>StarPlayers Aviator</span>
          <span>{state.feePercent ? state.feePercent+"% commission on profit for new bets" : "Connected to wallet balance"}</span>
        </footer>
      </div>
      {state.notice.message && <div key={state.notice.id} className="av-toast" role="status">{state.notice.message}</div>}
      {helpOpen && (
        <div className="av-modal-cover" onMouseDown={(e) => { if (e.target === e.currentTarget) setHelpOpen(false); }}>
          <section className="av-modal" role="dialog" aria-modal="true" aria-label="How Aviator works">
            <button className="av-close" aria-label="Close" onClick={() => setHelpOpen(false)}>×</button>
            <h2>HOW TO PLAY</h2>
            <ol>
              <li>Choose an amount on either of the two independent panels.</li>
              <li>Tap <b>BET</b> while the next flight is waiting. {cashMode?'Accepted entries are final.':'You can cancel queued bets before takeoff.'}</li>
              <li>After takeoff, the multiplier increases. Tap <b>CASH OUT</b> before the plane flies away.</li>
              <li>Use <b>Auto</b> to set a cash-out multiplier and optionally repeat a bet on the next round.</li>
            </ol>
            <button className="av-info-button" onClick={() => setHelpOpen(false)}>LET'S PLAY</button>
          </section>
        </div>
      )}
      {histOpen && (
        <div className="av-modal-cover" onMouseDown={(e) => { if (e.target === e.currentTarget) setHistOpen(false); }}>
          <section className="av-modal" role="dialog" aria-modal="true" aria-label="Flight history">
            <button className="av-close" aria-label="Close" onClick={() => setHistOpen(false)}>×</button>
            <h2>ROUND HISTORY</h2>
            <div className="av-modal-chips">
              {recent.map((m, i) => (
                <span key={i} className={`av-h-chip av-chip-${multColor(m)}`}>{m.toFixed(2)}x</span>
              ))}
            </div>
            <button className="av-info-button" onClick={() => setHistOpen(false)}>CLOSE</button>
          </section>
        </div>
      )}
    </div>
  );
}
