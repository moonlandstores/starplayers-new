"use strict";
const crypto = require("node:crypto");
const { hasAccess } = require("./access-pass");
const { balanceOf, balancePath } = require("./game-wallet");

const {
  cashWalletPath,
  debitGameEntry,
  settleGameEntry,
} = require("./game-wallet");
const WAIT = 6000,
  CUT = 3000,
  CAP = 1000,
  LIMIT = 160,
  HISTORY_LIMIT = 50;
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
const money = (n) => Math.round(n * 100) / 100;
const fail = (status, message) => {
  throw Object.assign(Error(message), { status });
};
const slope = ((55.61 - 50.22) * 1000) / Math.log2(100 / 64);
const atX = (x) =>
  x <= 64 ? 8370 * Math.log2(x) : 50220 + slope * Math.log2(x / 64);
const curve = (ms) =>
  Math.min(
    CAP,
    Math.floor(
      100 *
        (ms <= 50220
          ? 2 ** (Math.max(0, ms) / 8370)
          : 64 * 2 ** ((ms - 50220) / slope)) +
        1e-8,
    ) / 100,
  );
const result = (id, seed) => {
  const bits = parseInt(hash("patang-v1|" + id + "|" + seed).slice(0, 13), 16);
  return Math.min(CAP, Math.floor(100 / (1 - bits / 2 ** 52)) / 100);
};
function round(id) {
  const seed = crypto.randomBytes(32).toString("hex");
  return {
    id,
    seed,
    hash: hash(id + "|" + seed),
    x: result(id, seed),
    bets: {},
  };
}
const cutAt = (s) => s.start + Math.ceil(atX(s.live.x));
const phase = (s, now) =>
  now < s.start ? "waiting" : now < cutAt(s) ? "flying" : "cut";
const proof = (r) => ({ id: r.id, seed: r.seed, hash: r.hash, x: r.x });
const publicBet = (b) => ({
  feePercent: b.feePercent||0,
  panel: b.panel,
  name: b.name,
  amount: b.amount,
  target: b.target,
  status: b.status,
  paid: b.paid || 0,
  x: b.x || 0,
});
function createEngine(
  store,
  local,
  clock = Date.now,
  makeRound = round,
  cash = false,
) {
  const mode = cash ? "cash" : "practice";
  const STATE = "patangLive/" + mode;
  const walletPath = cash ? cashWalletPath : balancePath;
  const valueOf = (w) => (cash ? (w?.cashPaise || 0) / 100 : balanceOf(w));
  const personal = (id) => "patangPlayers/" + mode + "_" + id;
  const entry = (playerId, betId, id) => ({
    playerId,
    betId,
    roundId: String(id),
    game: "patang",
  });
  let initialized = false;
  async function init() {
    if (initialized) return;
    const existing = await store.get(STATE);
    if (existing && (existing.history || []).length <= HISTORY_LIMIT) {
      initialized = true;
      return;
    }
    await store.tx(async (t) => {
      const current = await t.get(STATE);
      if (current) {
        if ((current.history || []).length > HISTORY_LIMIT) {
          t.set(STATE, { ...current, history: current.history.slice(0, HISTORY_LIMIT) });
        }
        return;
      }
      t.set(STATE, {
          live: makeRound(1),
          next: makeRound(2),
          start: clock() + WAIT,
          history: [],
          top: [],
          topX: [],
        });
    });
    initialized = true;
  }
  // Hold only the matching ticket while an earlier manual exit is in flight.
  // The unguessable ticket is private. The transaction still validates ownership.
  const arrivals = new Map();
  function holdCash(cmd, at) {
    if (cmd?.kind !== "cash" || typeof cmd.ticket !== "string" ||
        !/^[a-f0-9-]{36}$/i.test(cmd.ticket) || ![1,2].includes(cmd.panel) ||
        !Number.isSafeInteger(cmd.round)) return () => {};
    const key = [cmd.round,cmd.panel,cmd.ticket].join(":");
    const group = arrivals.get(key) || new Set();
    const arrival = {at};
    group.add(arrival);
    arrivals.set(key,group);
    return () => {
      group.delete(arrival);
      if (!group.size && arrivals.get(key) === group) arrivals.delete(key);
    };
  }
  async function action(id, cmd, compact = false, session = null, sessionDoc = null, receivedAt = clock()) {
    const release = holdCash(cmd,receivedAt);
    try { return await transact(id,cmd,compact,session,sessionDoc,receivedAt); }
    finally { release(); }
  }
  async function transact(id, cmd, compact = false, session = null, sessionDoc = null, receivedAt = clock()) {
    if (
      ![1, 2].includes(cmd.panel) ||
      !Number.isSafeInteger(cmd.round) ||
      !["bet", "cancel", "cash"].includes(cmd.kind) ||
      typeof cmd.key !== "string" ||
      !/^[a-f0-9-]{36}$/i.test(cmd.key)
    )
      fail(400, "Invalid command");
    if (
      cmd.kind === "bet" &&
      (!Number.isInteger(cmd.amount) ||
        cmd.amount < 1 ||
        cmd.amount > 10000 ||
        !(
          cmd.target === null ||
          (Number.isFinite(cmd.target) &&
            money(cmd.target) === cmd.target &&
            cmd.target >= 1.01 &&
            cmd.target <= CAP)
        ))
    )
      fail(400, "Amount 1–10,000 aur auto target 1.01–1000 rakhein");
    if (cmd.quote100 !== undefined && (cmd.kind !== "cash" || !Number.isSafeInteger(cmd.quote100) ||
        cmd.quote100 < 100 || cmd.quote100 > CAP * 100)) fail(400, "Invalid cash out quote");
    await init();
    return store.tx(async (transaction) => {
      // Wallet helpers read these same records. Share the in-flight reads only
      // within this transaction attempt, including Firestore retries.
      const reads = new Map();
      const t = {
        get(path) {
          if (!reads.has(path)) reads.set(path, transaction.get(path));
          return reads.get(path);
        },
        set: (path, value) => transaction.set(path, value),
      };
      const receipt = "patangOps/" + mode + "_" + id + "_" + cmd.key;
      const paths = [
          STATE,
          receipt,
          "players/" + id,
          walletPath(id),
          cmd.kind === "bet" ? "settings/practice" : null,
          compact && cmd.kind === "bet" ? null : personal(id),
          sessionDoc,
          ...(cash && /^[a-f0-9-]{36}$/i.test(cmd.kind === "bet" ? cmd.key : cmd.ticket)
            ? [walletPath(id) + "/bets/patang:" + (cmd.kind === "bet" ? cmd.key : cmd.ticket)] : []),
      ];
      const required = paths.filter(Boolean);
      const values = transaction.getMany
        ? await transaction.getMany(required)
        : await Promise.all(required.map(path => transaction.get(path)));
      required.forEach((path,index) => reads.set(path,values[index]));
      const [s, prior, user, wallet, config, ledger] = paths.map(path => reads.get(path));
      const signature = hash(
        JSON.stringify([
          cmd.kind,
          cmd.round,
          cmd.panel,
          cmd.ticket,
          cmd.amount,
          cmd.target,
          cmd.minimum,
          ...(cmd.quote100 === undefined ? [] : [cmd.quote100]),
        ]),
      );
      // The player read in this transaction also validates the HTTP session.
      if (sessionDoc) {
        session = reads.get(sessionDoc);
        if (!session || session.id !== id) fail(401, "Session expired");
      }
      if (session && (!user || !user.password || user.suspended || user.archived ||
          user.version !== session.version || session.expires <= clock()))
        fail(401, "Session expired");
      if (prior) {
        if (prior.signature !== signature) fail(409, "Action ID already used");
        return { message: prior.message, snapshot: snapshot(id, s, valueOf(wallet), ledger?.rows, compact && cmd.kind === "bet") };
      }
      if (
        !user ||
        user.archived ||
        user.suspended ||
        !(cash ? user.firstCashDeposit : hasAccess(user, local))
      )
        fail(403, "Game unlock karein");
      const now = cmd.kind === "cash" ? receivedAt : clock(),
        p = phase(s, now),
        r = [s.live, s.next].find((v) => v.id === cmd.round);
      if (!r) fail(409, "Udaan badal gayi");
      const slot = id + "_" + cmd.panel,
        b = r.bets[slot];
      let delta, response, updatedRows = ledger?.rows;
      if (cmd.kind === "bet") {
        if (config?.games?.patang === false) fail(403, "Patang Udaan paused");
        if (r !== (p === "waiting" ? s.live : s.next) || b)
          fail(409, "Panel ya udaan badal gayi");
        if (Object.keys(r.bets).length >= LIMIT) fail(409, "Udaan full");
        if (
          cmd.minimum != null &&
          (!Number.isFinite(cmd.minimum) ||
            cmd.minimum < 0 ||
            valueOf(wallet) - cmd.amount < cmd.minimum)
        )
          fail(409, "Auto Bet minimum balance aa gaya");
        if (valueOf(wallet) < cmd.amount) fail(409, "Balance kam hai");
        delta = -cmd.amount;
        if (cash)
          await debitGameEntry(t, {
            ...entry(id, cmd.key, r.id),
            stakePaise: cmd.amount * 100,
            feePercent:config?.flightFees?.patang||0,
            autoTargetHundredths: cmd.target
              ? Math.round(cmd.target * 100)
              : null,
          });
        r.bets[slot] = {
          id,
          name: (user.name || "Khiladi").split(" ")[0].slice(0, 18),
          panel: cmd.panel,
          amount: cmd.amount,
          target: cmd.target,
          status: "open",
          ticket: cmd.key,
          feePercent:config?.flightFees?.patang||0,
        };
        response = {
          message: r === s.next ? "Agli udaan ke liye queued" : "Patang taiyar",
        };
      } else {
        if (!b || b.status !== "open" || cmd.ticket !== b.ticket)
          fail(409, "Bet badal chuki hai");
        if (cmd.kind === "cancel") {
          if (r === s.live && p !== "waiting")
            fail(409, "Patang uth chuki hai");
          delta = b.amount;
          if (cash)
            await settleGameEntry(t, {
              ...entry(id, b.ticket, r.id),
              kind: "refund",
            });
          updatedRows = record(t, id, ledger, {
            ...publicBet(b),
            status: "cancelled",
            round: r.id,
          });
          delete r.bets[slot];
          response = { message: "Bet cancel · amount wapas" };
        } else {
          if (p !== "flying" || r !== s.live)
            fail(409, "Dor kat gayi ya udaan shuru nahi hui");
          const liveX = curve(now - s.start);
          const x = Math.min(liveX, b.target || CAP, (cmd.quote100 ?? CAP * 100) / 100);
          if (cash)
            await settleGameEntry(t, {
              ...entry(id, b.ticket, r.id),
              kind: "payout",
              multiplierHundredths: Math.round(x * 100),
            });
          delta = win(s, b, x);
          updatedRows = record(t, id, ledger, { ...publicBet(b), round: r.id });
          response = {
            message: "Cash out · " + delta + (cash ? " ₹" : " coins"),
          };
        }
      }
      if (!cash)
        t.set(walletPath(id), {
          ...wallet,
          coins: money(valueOf(wallet) + delta),
        });
      s.revision = (s.revision || 0) + 1;
      t.set(STATE, s);
      t.set(receipt, { ...response, signature });
      return { ...response, snapshot: snapshot(id, s, money(valueOf(wallet) + delta), updatedRows, compact && cmd.kind === "bet") };
    });
  }
  function record(t, id, old, row) {
    const rows = [row, ...(old?.rows || [])].slice(0, 100);
    t.set(personal(id), { rows });
    return rows;
  }
  function netPrize(b,x){
    const stake=Math.round(b.amount*100);
    const gross=cash?Number(BigInt(stake)*BigInt(Math.round(x*100))/100n):Math.round(money(b.amount*x)*100);
    return (gross-Math.floor(Math.max(0,gross-stake)*(b.feePercent||0)/100))/100;
  }
  function win(s, b, x) {
    Object.assign(b, { x, paid: netPrize(b,x), status: "won" });
    s.top = [{ ...publicBet(b), round: s.live.id }, ...s.top]
      .sort((a, c) => c.paid - a.paid)
      .slice(0, 30);
    s.topX = [{ ...publicBet(b), round: s.live.id }, ...(s.topX || [])]
      .sort((a, c) => c.x - a.x)
      .slice(0, 30);
    return b.paid;
  }
  // Each settlement owns its wallet, bet and personal history in one transaction.
  function due(s, b, now) {
    const group = arrivals.get([s.live.id,b.panel,b.ticket].join(":"));
    if (group && [...group].some(({at}) => at >= s.start && at < cutAt(s))) return false;
    return (
      b.status === "open" &&
      (now >= cutAt(s) ||
        (b.target &&
          b.target < s.live.x &&
          now >= s.start + Math.ceil(atX(b.target))))
    );
  }
  async function tick() {
    await init();
    let s = await store.get(STATE);
    let changed = false;
    for (const [slot, b] of Object.entries(s.live.bets)) {
      if (!due(s, b, clock())) continue;
      changed = true;
      await store.tx(async (t) => {
        const v = await t.get(STATE),
          bet = v.live.bets[slot];
        if (v.live.id !== s.live.id || !bet || !due(v, bet, clock())) return;
        const [wallet, ledger] = await Promise.all([
          t.get(walletPath(bet.id)),
          t.get(personal(bet.id)),
        ]);
        if (bet.target && bet.target < v.live.x) {
          if (cash)
            await settleGameEntry(t, {
              ...entry(bet.id, bet.ticket, v.live.id),
              kind: "payout",
              multiplierHundredths: Math.round(bet.target * 100),
            });
          const paid = win(v, bet, bet.target);
          if (!cash)
            t.set(walletPath(bet.id), {
              ...wallet,
              coins: money(valueOf(wallet) + paid),
            });
        } else {
          if (cash)
            await settleGameEntry(t, {
              ...entry(bet.id, bet.ticket, v.live.id),
              kind: "loss",
            });
          bet.status = "lost";
        }
        record(t, bet.id, ledger, { ...publicBet(bet), round: v.live.id });
        v.revision = (v.revision || 0) + 1;
      t.set(STATE, v);
      });
    }
    if (clock() >= cutAt(s) + CUT) {
      changed = true;
      await store.tx(async (t) => {
        const v = await t.get(STATE);
        if (
          v.live.id !== s.live.id || clock() < cutAt(v) + CUT ||
          Object.values(v.live.bets).some((b) => b.status === "open")
        )
          return;
        v.history = [proof(v.live), ...v.history].slice(0, HISTORY_LIMIT);
        v.live = v.next;
        v.next = makeRound(v.live.id + 1);
        v.start = clock() + WAIT;
        v.revision = (v.revision || 0) + 1;
      t.set(STATE, v);
      });
    }
    return changed ? store.get(STATE) : s;
  }
  // Timer and reconnects share a single in-flight settlement pass.
  let settling;
  function advance() {
    if (!settling) settling = tick().finally(() => { settling = null; });
    return settling;
  }
  async function view(id) {
    await init();
    let [s, w, l] = await Promise.all([
      store.get(STATE),
      store.get(walletPath(id)),
      store.get(personal(id)),
    ]);
    if (clock() >= cutAt(s) + CUT) {
      s = await advance();
      [w, l] = await Promise.all([store.get(walletPath(id)), store.get(personal(id))]);
    }
    return snapshot(id, s, valueOf(w), l?.rows);
  }
  function snapshot(id, s, coins, personalRows, omitPersonal = false) {
    const now = clock(),
      p = phase(s, now);
    const mine = (r) =>
      [1, 2].map((i) => {
        const b = r.bets[id + "_" + i];
        return b ? { ...publicBet(b), ticket: b.ticket } : null;
      });
    const currentHand = mine(s.live), nextHand = mine(s.next);
    const handStamp = hash(JSON.stringify([currentHand, nextHand]));
    const rows = Object.values(s.live.bets)
      .map((b) => ({ ...publicBet(b), mine: b.id === id }))
      .sort((a, b) => Number(b.mine) - Number(a.mine));
    return {
      id: s.live.id,
      nextId: s.next.id,
      hash: s.live.hash,
      nextHash: s.next.hash,
      now,
      start: s.start,
      phase: p,
      nextRoundAt: p === "cut" ? cutAt(s) + CUT : null,
      crash: p === "cut" ? s.live.x : null,
      history: (p === "cut" ? [proof(s.live), ...s.history] : s.history).slice(
        0,
        HISTORY_LIMIT,
      ),
      coins,
      revision: s.revision || 0,
      unit: cash ? "₹" : "coins",
      handStamp,
      mine: currentHand,
      queued: nextHand,
      rows,
      players: new Set(Object.values(s.live.bets).map((b) => b.id)).size,
      ...(omitPersonal ? {} : { personal: personalRows || [] }),
      top: s.top,
      topX: s.topX || [],
    };
  }
  function schedule(s) {
    const now = clock(),
      p = phase(s, now);
    const next = [
      s.start,
      cutAt(s),
      cutAt(s) + CUT,
      ...Object.values(s.live.bets)
        .filter((b) => b.status === "open" && b.target && b.target < s.live.x)
        .map((b) => s.start + Math.ceil(atX(b.target))),
    ].filter((x) => x > now);
    return {
      key: s.live.id + "-" + p + "-" + (s.revision || 0),
      delay: next.length ? Math.min(...next) - now : 20,
    };
  }
  return { action, holdCash, tick: advance, view, schedule, snapshot };
}
function install({ app, store, wrap, auth, patangActionSession = auth, rate, local, cashEnabled }) {
  const engine = createEngine(store, local, Date.now, round, cashEnabled);
  let bindStream = () => false;
  app.get(
    "/api/patang",
    wrap(auth),
    rate(300, 60000),
    wrap(async (req, res) => {
      const stream = bindStream(req);
      res.json({...await engine.view(req.player.id), stream, socketActions:stream});
    }),
  );
  let wake = () => {};
  let mirror = () => {};
  app.post(
    "/api/patang",
    (req, res, next) => {
      req.patangArrival = Date.now();
      if (req.body?.kind === "cash") {
        const release = engine.holdCash(req.body, req.patangArrival);
        const deadline = setTimeout(release, 10000);
        deadline.unref();
        res.once("close", () => { clearTimeout(deadline); release(); });
      }
      next();
    },
    wrap(patangActionSession),
    rate(120, 60000),
    wrap(async (req, res) => {
      const receipt = await engine.action(req.player.id, req.body || {}, req.body?.fast === true, req.patangSession, null, req.patangArrival);
      res.json(receipt);
      mirror(req.player.id, receipt.snapshot);
      wake();
    }),
  );
  app.locals.startPatang = (io) => {
    // An authenticated HTTP snapshot leases the matching browser socket.
    // Wire events carry table data and a hand digest, never tickets or balances.
    const watchers = new Map();
    const limits = new Map();
    mirror = (id, frame, sender) => {
      for (const watcher of watchers.values()) {
        if (watcher.id !== id || watcher.socket === sender || watcher.expires <= Date.now()) continue;
        Promise.all([store.get(watcher.sessionDoc),store.get("players/" + id)])
          .then(([session, player]) => {
            if (watchers.get(watcher.socket.id) === watcher && session?.id === id &&
                session.expires > Date.now() && player?.password && !player.archived &&
                !player.suspended && session.version === player.version)
              watcher.socket.emit("patang:account", frame);
          }).catch(err => console.error("Patang device sync:", err.message));
      }
    };
    bindStream = req => {
      const socket = io.sockets.sockets.get(req.query.socket);
      if (!socket || !req.sessionToken) return false;
      const cookies = (socket.handshake.headers.cookie || "").split(";").map(v => v.trim());
      if (!cookies.includes("starplayers_session=" + req.sessionToken)) return false;
      watchers.set(socket.id, {socket, id:req.player.id, sessionDoc:"sessions/"+hash(req.sessionToken), expires:Date.now()+45000});
      return true;
    };
    io.on("connection", socket => {
      socket.on("patang:action", async (cmd, reply) => {
        if (typeof reply !== "function") return;
        const viewer = watchers.get(socket.id);
        if (!viewer || viewer.expires <= Date.now()) return reply({fallback:true});
        const now = Date.now();
        let quota = limits.get(viewer.id);
        if (!quota || quota.until <= now) {
          for (const [id, item] of limits) if (item.until <= now) limits.delete(id);
          quota = {count:0, until:now + 60000};
          limits.set(viewer.id, quota);
        }
        if (++quota.count > 120) return reply({status:429, message:"Thodi der baad try karein"});
        try {
          const receipt = await engine.action(viewer.id, cmd || {}, true, null, viewer.sessionDoc);
          reply(receipt);
          mirror(viewer.id, receipt.snapshot, socket);
          wake();
        } catch (e) {
          reply({status:e.status || 500, message:e.status ? e.message : "Server request failed"});
        }
      });
      socket.on("patang:watch", () => socket.join("patang-legacy"));
      socket.on("patang:leave", () => { watchers.delete(socket.id);socket.leave("patang-legacy"); });
      socket.once("disconnect", () => watchers.delete(socket.id));
    });
    function publish(state) {
      const frames = new Map();
      for (const [key, watcher] of watchers) {
        if (watcher.expires <= Date.now()) { watchers.delete(key); continue; }
        if (!frames.has(watcher.id)) {
          const {coins, personal, mine, queued, ...frame} = engine.snapshot(watcher.id, state);
          frames.set(watcher.id, frame);
        }
        watcher.socket.emit("patang:table", frames.get(watcher.id));
      }
    }
    let cutTimer, scheduledRound;
    function scheduleCut(state) {
      if (scheduledRound === state.live.id) return;
      scheduledRound = state.live.id;
      clearTimeout(cutTimer);
      const id = state.live.id, crash = state.live.x, deadline = cutAt(state);
      function announce() {
        const now = Date.now();
        if (now < deadline) {
          cutTimer = setTimeout(announce, deadline - now);
          cutTimer.unref();
          return;
        }
        for (const watcher of watchers.values()) {
          if (watcher.expires > now)
            watcher.socket.emit("patang:cut", {id,phase:"cut",crash,now,nextRoundAt:deadline+CUT});
        }
      }
      announce();
    }
    let timer,
      running = false,
      dirty = false,
      stopped = false,
      previous = "";
    async function loop() {
      if (stopped) return;
      if (running) {
        dirty = true;
        return;
      }
      running = true;
      let delay = 1000;
      try {
        const state = await engine.tick();
        scheduleCut(state);
        const next = engine.schedule(state);
        delay = next.delay;
        if (previous !== next.key) {
          publish(state);
          io.to("patang-legacy").emit("patang:refresh");
        }
        previous = next.key;
      } catch (e) {
        console.error("Patang tick:", e.message);
      }
      running = false;
      timer = setTimeout(loop, dirty ? 20 : Math.max(20, delay));
      dirty = false;
      timer.unref();
    }
    wake = () => {
      clearTimeout(timer);
      if (running) {
        dirty = true;
        return;
      }
      loop();
    };
    loop();
    return () => {
      stopped = true;
      clearTimeout(cutTimer);
      clearTimeout(timer);
    };
  };
}
module.exports = { install, createEngine, curve, atX, result, round };
