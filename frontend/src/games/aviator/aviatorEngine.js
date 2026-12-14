export const WAIT_MS = 5900;
export const CRASH_HOLD_MS = 2900;
const ROUND_LIMIT = 100;
const MAX_MULT = 100;

export const DOUBLING_MS = 8370;
export const K_PER_MS = Math.LN2 / DOUBLING_MS;

// Money rounding (credits, payouts).
export const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
// Multiplier rounding: always DOWN to the hundredth, so the shown/paid multiplier
// is never ahead of the true curve value (Math.round could show 2.00x at 1.995x).
export const floor2 = (v) => Math.floor(v * 100 + 1e-9) / 100;

export const curveMs = (ms) => floor2(Math.min(MAX_MULT, Math.exp(Math.max(0, ms) * K_PER_MS)));
// Backwards-compatible seconds version.
export const curve = (seconds) => curveMs(Math.max(0, seconds) * 1000);
// Inverse: how many ms until the curve reaches multiplier m.
export const msForMultiplier = (m) => Math.log(Math.max(1, m)) / K_PER_MS;
// Instantaneous speed dM/dt = K * M, in x per second.
export const growthPerSecond = (m) => K_PER_MS * 1000 * m;
// Longest possible flight: time to reach ROUND_LIMIT plus a 2 s safety margin.
const MAX_FLIGHT_MS = msForMultiplier(ROUND_LIMIT) + 2000;

// Multiplier to DISPLAY right now: extrapolates the curve locally between server
// packets (smooth 60/120 fps), and never goes below the last server value.
export function liveMultiplier(round, now) {
  if (!round || round.phase !== 'flying' || !Number.isFinite(round.phaseStarted)) return round?.multiplier ?? 1;
  return Math.max(round.multiplier || 1, curveMs(now - round.phaseStarted));
}
export const formatCredits = (value) =>
  Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function sampleCrashPoint() {
  let random = Math.random();
  try {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const a = new Uint32Array(1);
      crypto.getRandomValues(a);
      random = a[0] / 4294967296;
    }
  } catch { /* fallback */ }
  return round2(Math.max(1.0, Math.min(ROUND_LIMIT, Math.floor(97 / (1 - random)) / 100)));
}

function freshBet(index) {
  return {
    id: index,
    amount: index === 0 ? 20 : 10,
    status: 'idle',
    forRound: null,
    autoMode: false,
    autoTarget: 2.0,
    autoRepeat: false,
    paid: 0,
    exitMult: null,
  };
}

export function makeInitialState(credits = 1000, now = Date.now()) {
  return {
    phase: 'waiting',
    clock: now,
    phaseStarted: now,
    phaseEnds: now + WAIT_MS,
    roundId: 1,
    multiplier: 1,
    crashPoint: null,
    bets: [freshBet(0), freshBet(1)],
    credits: round2(Number(credits) || 0),
    history: [],
    records: [],
    notice: { id: 0, message: '' },
    lastWin: 0,
    totalWins: 0,
    totalFlights: 0,
  };
}

function notice(state, message) {
  return { ...state, notice: { id: state.notice.id + 1, message } };
}
function changeBet(state, id, fn) {
  return { ...state, bets: state.bets.map((b) => (b.id === id ? fn(b) : b)) };
}
function appendRecord(list, rec) {
  return [rec, ...list].slice(0, 50);
}

export function flightPrize(amount,multiplier,fee=0){
  const stake=Math.round(amount*100), gross=Math.floor(stake*Math.round(multiplier*100)/100);
  return (gross-Math.floor(Math.max(0,gross-stake)*fee/100))/100;
}
function settleOne(state, betId, amount, multiplier, mode = 'manual') {
  const b = state.bets.find((bet) => bet.id === betId);
  if (!b || b.status !== 'active') return state;
  const paid = flightPrize(amount,multiplier,b.feePercent);
  const bets = state.bets.map((bet) =>
    bet.id === betId ? { ...bet, status: 'cashed', paid, exitMult: multiplier } : bet
  );
  return {
    ...state,
    bets,
    credits: round2(state.credits + paid),
    lastWin: paid,
    totalWins: state.totalWins + 1,
    records: appendRecord(state.records, {
      id: `${state.roundId}-${betId}`,
      round: state.roundId,
      amount,
      paid,
      multiplier,
      result: 'cashout',
      mode,
    }),
    notice: {
      id: state.notice.id + 1,
      message: `Panel ${betId + 1} • Cashed out ₹${formatCredits(paid)} at ${multiplier.toFixed(2)}x`,
    },
  };
}

export function aviatorReducer(state, action) {
  if(action.type==='FLIGHT_FEE')return {...state,feePercent:action.percent};
  const now = action.now ?? Date.now();
  if(state.cashMode){
    if(action.type==='SYNC_SERVER'){
      const r=action.round;
      if(!r || (state.streamId===r.streamId && r.serverNow<state.lastPacketTime))return state;
      return {...state,streamId:r.streamId,lastPacketTime:r.serverNow,roundId:r.roundId,
        phase:r.phase,phaseStarted:r.phaseStarted,phaseEnds:r.phaseEnds,clock:r.serverNow,
        multiplier:r.multiplier,crashPoint:r.crashPoint,history:r.history||[],
        totalFlights:state.totalFlights+Number(r.phase==='crashed'&&(state.phase!=='crashed'||state.roundId!==r.roundId))};
    }
    if(action.type==='CASH_NOTICE')return notice(state,action.message);
    if(action.type==='CASH_ACCOUNT'){
      const {panels,cashPaise,lastPayout}=action.snapshot;
      let records=state.records;
      for(const ticket of panels){
        const receipt=ticket?.receipt;
        if(!receipt||records.some(row=>row.id===receipt.betId))continue;
        records=appendRecord(records,{id:receipt.betId,round:ticket.roundId,
          amount:-ticket.entryReceipt.deltaPaise/100,paid:receipt.deltaPaise/100,
          multiplier:receipt.multiplierHundredths/100,result:receipt.kind==='payout'?'cashout':'lost'});
      }
      return {...state,credits:cashPaise/100,records,lastPayout,
        totalWins:records.filter(row=>row.result==='cashout').length,
        bets:state.bets.map((b,index)=>{
          const ticket=panels[index];
          if(!ticket || Number(ticket.roundId)!==state.roundId)return {...b,status:'idle',forRound:null};
          const receipt=ticket.receipt;
          return {...b,feePercent:ticket.entryReceipt.feePercent||0,amount:-ticket.entryReceipt.deltaPaise/100,forRound:Number(ticket.roundId),
            autoMode:ticket.target!=null,autoTarget:ticket.target==null?b.autoTarget:ticket.target/100,
            status:receipt?(receipt.kind==='payout'?'cashed':'lost'):(state.phase==='waiting'?'queued':'active'),
            paid:(receipt?.deltaPaise||0)/100,exitMult:receipt?.multiplierHundredths/100};
        })};
    }
    if(!['SET_AMOUNT','SET_AUTO_MODE','SET_AUTO_TARGET','SET_AUTO_REPEAT'].includes(action.type))return state;
  }
  switch (action.type) {
    case 'SYNC_SERVER': {
      const round = action.round;
      if (!round || !['waiting', 'flying', 'crashed'].includes(round.phase) || !Number.isInteger(round.roundId)) {
        return state;
      }
      const restarted = state.streamId && state.streamId !== round.streamId;
      if (!restarted && (round.roundId < state.roundId || round.serverNow < state.lastPacketTime)) return state;
      const sameRound = !restarted && round.roundId === state.roundId;
      if (sameRound && ((state.phase === 'crashed') ||
          (state.phase === 'flying' && round.phase === 'waiting'))) return state;

      let bets = state.bets;
      let credits = state.credits;
      let history = state.history;
      let totalFlights = state.totalFlights;
      let records = state.records;
      let lastWin = state.lastWin;
      let totalWins = state.totalWins;

      if (Array.isArray(round.history)) history = round.history.slice(0, 25);
      let settled = { ...state, roundId: round.roundId, bets, credits, records, lastWin, totalWins };
      for (const bet of bets) {
        if (!['active', 'queued'].includes(bet.status)) continue;
        if (!restarted && bet.forRound > round.roundId) continue;
        const past = !restarted && bet.forRound < round.roundId;
        const outcome = past ? history.find((entry) => entry.id === bet.forRound)?.mult
          : round.phase === 'crashed' ? round.multiplier : undefined;
        if (restarted || (past && outcome == null)) {
          settled.credits = round2(settled.credits + bet.amount);
          settled = changeBet(settled, bet.id, () => ({ ...bet, status: 'idle', forRound: null }));
          continue;
        }
        if (!past && round.phase === 'waiting') continue;
        settled = changeBet(settled, bet.id, () => ({ ...bet, status: 'active' }));
        if (bet.autoMode && (outcome == null ? round.multiplier >= bet.autoTarget : outcome > bet.autoTarget)) {
          settled = settleOne({ ...settled, roundId: bet.forRound }, bet.id, bet.amount, bet.autoTarget, 'auto');
        } else if (outcome != null) {
          settled = changeBet(settled, bet.id, () => ({ ...bet, status: 'lost', paid: 0, exitMult: null }));
          settled.records = appendRecord(settled.records, { id: bet.forRound + '-' + bet.id,
            round: bet.forRound, amount: bet.amount, paid: 0, multiplier: outcome, result: 'lost', mode: 'manual' });
        }
      }
      ({ bets, credits, records, lastWin, totalWins } = settled);
      if (round.phase === 'crashed' && (!sameRound || state.phase !== 'crashed')) totalFlights++;
      if (!sameRound) {
        bets = bets.map((bet) => {
          if (!['cashed', 'lost'].includes(bet.status) || (!restarted && bet.forRound === round.roundId)) return bet;
          if (!restarted && round.phase === 'waiting' && bet.autoRepeat && credits >= bet.amount) {
            credits = round2(credits - bet.amount);
            return { ...bet, feePercent:state.feePercent||0,status: 'queued', forRound: round.roundId, paid: 0, exitMult: null };
          }
          return { ...bet, status: 'idle', forRound: null, paid: 0, exitMult: null };
        });
      }

      const nextCrashPoint =
        round.phase === 'crashed'
          ? round.multiplier
          : typeof round.crashPoint === 'number'
            ? round.crashPoint
            : round.phase === 'waiting'
              ? null
              : state.crashPoint;

      const sameFlyingRound = sameRound && state.phase === 'flying' && round.phase === 'flying';
      const nextMultiplier =
        round.phase === 'waiting'
          ? 1
          : round.phase === 'crashed'
            ? round.multiplier
            : sameFlyingRound
              ? Math.max(state.multiplier || 1, round.multiplier || 1)
              : round.multiplier;

      return {
        ...state,
        streamId: round.streamId,
        lastPacketTime: round.serverNow,
        notice: settled.notice,
        phase: round.phase,
        roundId: round.roundId,
        multiplier: nextMultiplier,
        phaseStarted: sameFlyingRound && state.phaseStarted ? state.phaseStarted : round.phaseStarted,
        phaseEnds: round.phaseEnds,
        clock: round.serverNow || round.serverTime || now,
        crashPoint: nextCrashPoint,
        bets,
        credits,
        history,
        totalFlights,
        records,
        lastWin,
        totalWins,
      };
    }
    case 'SET_CREDITS': {
      const nextCredits = round2(Number(action.credits));
      if (!Number.isFinite(nextCredits) || nextCredits < 0 || state.credits === nextCredits) return state;
      return { ...state, credits: nextCredits };
    }
    case 'TICK': {
      if (state.streamId || action.serverManaged) return state;
      if (state.phase === 'waiting') {
        if (now < state.phaseEnds) return { ...state, clock: now };
        return {
          ...state,
          phase: 'flying',
          phaseStarted: now,
          multiplier: 1,
          crashPoint: action.crashPoint ?? sampleCrashPoint(),
          bets: state.bets.map((b) =>
            b.status === 'queued' && b.forRound === state.roundId ? { ...b, status: 'active' } : b
          ),
        };
      }
      if (state.phase === 'flying') {
        const elapsedMs = Math.max(0, now - state.phaseStarted);
        const rawMult = curveMs(elapsedMs);
        const nextMult = Math.max(state.multiplier || 1, rawMult);
        let result = state;
        for (const bet of state.bets) {
          if (
            bet.status === 'active' &&
            bet.autoMode &&
            state.crashPoint != null &&
            bet.autoTarget < state.crashPoint &&
            nextMult >= bet.autoTarget
          ) {
            result = settleOne(result, bet.id, bet.amount, bet.autoTarget, 'auto');
          }
        }
        const reachedCrash =
          (state.crashPoint != null && nextMult >= state.crashPoint) || elapsedMs > MAX_FLIGHT_MS;

        if (!reachedCrash) {
          return result.multiplier === nextMult ? result : { ...result, multiplier: nextMult, clock: now };
        }

        if (action.serverManaged) {
          return { ...result, multiplier: Math.min(state.crashPoint ?? nextMult, nextMult), clock: now };
        }

        const point = state.crashPoint ?? nextMult;
        const remainingBets = result.bets.map((b) =>
          b.status === 'active' ? { ...b, status: 'lost', paid: 0 } : b
        );
        let records = result.records;
        for (const bet of result.bets) {
          if (bet.status === 'active') {
            records = appendRecord(records, {
              id: `${state.roundId}-${bet.id}`,
              round: state.roundId,
              amount: bet.amount,
              paid: 0,
              multiplier: point,
              result: 'lost',
              mode: 'manual',
            });
          }
        }
        return {
          ...result,
          bets: remainingBets,
          records,
          phase: 'crashed',
          phaseStarted: now,
          phaseEnds: now + CRASH_HOLD_MS,
          multiplier: point,
          totalFlights: state.totalFlights + 1,
          history: [{ id: state.roundId, mult: point }, ...state.history].slice(0, 25),
        };
      }
      if (!action.serverManaged && state.phase === 'crashed' && now >= state.phaseEnds) {
        let credits = state.credits;
        const nextId = state.roundId + 1;
        const bets = state.bets.map((b) => {
          if (b.status === 'queued') return b;
          if (b.autoRepeat && (b.status === 'cashed' || b.status === 'lost') && credits >= b.amount) {
            credits = round2(credits - b.amount);
            return { ...b, feePercent:state.feePercent||0,forRound: nextId, status: 'queued', paid: 0, exitMult: null };
          }
          return { ...b, status: 'idle', forRound: null, paid: 0, exitMult: null };
        });
        return {
          ...state,
          credits,
          bets,
          clock: now,
          roundId: nextId,
          phase: 'waiting',
          phaseStarted: now,
          phaseEnds: now + WAIT_MS,
          multiplier: 1,
          crashPoint: null,
        };
      }
      return state;
    }
    case 'SET_AMOUNT': {
      const amount = round2(Number(action.amount));
      if (!Number.isFinite(amount) || amount < 1 || amount > 10000) return state;
      return changeBet(state, action.id, (b) =>
        b.status === 'idle' || b.status === 'lost' || b.status === 'cashed' ? { ...b, amount } : b
      );
    }
    case 'SET_AUTO_MODE':
      return changeBet(state, action.id, (b) => ({ ...b, autoMode: Boolean(action.enabled) }));
    case 'SET_AUTO_TARGET': {
      const target = round2(Number(action.value));
      if (!Number.isFinite(target) || target < 1.01 || target > 100) return state;
      return changeBet(state, action.id, (b) => ({ ...b, autoTarget: target }));
    }
    case 'SET_AUTO_REPEAT':
      return changeBet(state, action.id, (b) => ({ ...b, autoRepeat: Boolean(action.enabled) }));
    case 'PLACE': {
      const b = state.bets.find((bet) => bet.id === action.id);
      if (!b || b.status === 'queued' || b.status === 'active') return state;
      if (state.credits < b.amount) return notice(state, 'Your wallet balance is too low.');
      const roundId = state.phase === 'waiting' ? state.roundId : state.roundId + 1;
      const s = changeBet(state, action.id, (bet) => ({
        ...bet,feePercent:state.feePercent||0,
        status: 'queued',
        forRound: roundId,
        paid: 0,
        exitMult: null,
      }));
      return notice(
        { ...s, credits: round2(state.credits - b.amount) },
        `Panel ${action.id + 1} • ₹${formatCredits(b.amount)} queued for round #${roundId}`
      );
    }
    case 'CANCEL': {
      const b = state.bets.find((bet) => bet.id === action.id);
      if (!b || b.status !== 'queued') return state;
      const s = changeBet(state, action.id, (bet) => ({ ...bet, status: 'idle', forRound: null }));
      return notice(
        { ...s, credits: round2(state.credits + b.amount) },
        `Panel ${action.id + 1} • Bet cancelled; ₹${formatCredits(b.amount)} refunded`
      );
    }
    case 'CASH_OUT': {
      const b = state.bets.find((bet) => bet.id === action.id);
      if (!b || state.phase !== 'flying' || b.status !== 'active') return state;
      // `now` comes from the synced server clock at the exact moment of the click.
      const current = state.crashPoint == null
        ? liveMultiplier(state, now)
        : curveMs(now - state.phaseStarted);
      if (state.crashPoint != null && current >= state.crashPoint) return state;
      return settleOne(state, b.id, b.amount, current);
    }
    case 'RESET':
      return makeInitialState(action.credits ?? 0, now);
    default:
      return state;
  }
}