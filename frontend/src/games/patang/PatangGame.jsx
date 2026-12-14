import React, { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../practice";
import { connectSocket } from "../../socket";
import Stage, { elapsed, multiplier } from "./Stage";
import "./patang.css";
import "./patang-mobile.css";
import { createPatangAudio } from "./patangAudio";

const fmt = (n) =>
  Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const inr = n => "₹" + fmt(n);
const tint = (x) => (x >= 10 ? "pink" : x >= 2 ? "gold" : "blue");
function panelPrize(b,x){
  const stake=Math.round(b.amount*100), gross=Math.floor(stake*Math.round(x*100)/100);
  return (gross-Math.floor(Math.max(0,gross-stake)*(b.feePercent||0)/100))/100;
}
// Keep listening for the original receipt even after starting the HTTP fallback.
function sendPatangAction(socket, body) {
  return new Promise((resolve, reject) => {
    let httpStarted = false;
    let socketDone = false;
    let httpError;
    function fallback() {
      if (httpStarted) return;
      httpStarted = true;
      api("/patang", body).then(resolve, error => {
        httpError = error;
        if (socketDone) reject(error);
      });
    }
    const timer = setTimeout(fallback, 600);
    socket.timeout(2500).emit("patang:action", body, (error, reply) => {
      clearTimeout(timer);
      socketDone = true;
      if (!error && reply?.snapshot) return resolve(reply);
      if (!error && reply?.status && !httpStarted) {
        return reject(Object.assign(Error(reply.message), {status:reply.status}));
      }
      if (httpError) return reject(httpError);
      fallback();
    });
  });
}
function Flight({ s, online, submit, modal }) {
  const [frame, setFrame] = useState(null);
  useEffect(() => {
    if (s.phase !== "flying") return;
    let raf, last;
    function draw() {
      const x = multiplier(elapsed(s));
      if (x !== last) {
        last = x;
        setFrame({ id:s.id, x });
      }
      raf = requestAnimationFrame(draw);
    }
    draw();
    return () => cancelAnimationFrame(raf);
  }, [s]);
  const live = s.phase === "cut" ? s.crash : s.phase === "waiting" ? 1
    : frame?.id === s.id ? frame.x : multiplier(elapsed(s));
  return (<>
            <Stage displayX={live} snapshot={s} online={online} />
            <div className="pu-panels">
              {[0, 1].map((i) => (
                <Panel
                  key={i}
                  live={live}
                  index={i}
                  s={s}
                  online={online}
                  submit={submit}
                  modal={modal}
                />
              ))}
            </div>
  </>);
}
function Panel({ index, live, s, online, submit, modal }) {
  const [amount, setAmount] = useState("100"),
    [tab, setTab] = useState("Bet"),
    [target, setTarget] = useState("2.00");
  const [enabled, enable] = useState(false),
    [auto, setAuto] = useState(false);
  const [pending, setPending] = useState(null);
  const pointerSent = useRef(false);
  const last = useRef(0),
    lock = useRef(false),
    button = useRef();
  const current = s.mine[index],
    queued = s.queued[index],
    flying = s.phase === "flying",
    waiting = s.phase === "waiting";
  const active = current?.status === "open" && flying;
  const bet = active ? current : queued || (waiting ? current : null);
  const won = current?.status === "won";
  const exiting = pending?.kind === "cash" && pending.round === s.id && !won;
  const showExit = exiting || (won && !queued && (!pending || pending.kind === "cash"));
  const kind = active ? "cash" : bet ? "cancel" : "bet";
  const units = inr;
  async function act(automatic = false) {
    if (lock.current || !online) return false;
    lock.current = true;
    const quote100 = active ? Math.round(live * 100) : undefined;
    setPending({round:s.id, quoteAmount:active ? panelPrize(current,quote100/100) : null, kind, amount:Number(amount), queued:!waiting});
    const id = active || waiting ? s.id : s.nextId;
    const ok = await submit({
      kind,
      panel: index + 1,
      round: id,
      ticket: bet?.ticket,
      quote100,
      minimum: null,
      amount: Number(amount),
      target: tab === "Auto" && enabled ? Number(target) : null,
    });
    if (automatic && !ok) setAuto(false);
    lock.current = false;
    setPending(null);
    return ok;
  }
  useEffect(() => {
    if (
      !auto ||
      !online ||
      !waiting ||
      current ||
      last.current === s.id ||
      lock.current
    )
      return;
    if (
      s.coins < Number(amount)
    ) {
      setAuto(false);
      return;
    }
    last.current = s.id;
    act(true);
  }, [s, auto, online]);
  useEffect(() => {
    const key = (e) => {
      if (
        e.code === "Space" &&
        Number(e.shiftKey) === index &&
        !e.repeat &&
        !modal &&
        !e.target.closest("input,button,select,textarea,dialog")
      ) {
        e.preventDefault();
        button.current?.click();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, index]);
  const label = pending ? ({cash:"EXIT BHEJA",cancel:"Cancelling…",bet:pending.queued ? "Agli udaan · Bet sent" : "Bet sent"}[pending.kind]) : active
    ? "Cash Out"
    : bet
      ? "Cancel"
      : waiting
        ? "Patang Udao"
        : "Agli udaan";
  return (
    <article data-mode={tab} aria-busy={!!pending} className={"pu-panel " + (active ? "active" : "")}>
      <header>
        <b>
          PATANG {index + 1}
          {exiting ? " · EXIT BHEJA" : won && !queued && !pending ? " · CASHED OUT" : pending?.kind === "bet" ? " · BET SENT" : pending ? " · CANCELLING" : active ? " · HAWA MEIN" : queued ? " · QUEUED" : ""}
        </b>
        <div className="pu-switch">
          {["Bet", "Auto"].map((v) => (
            <button key={v} aria-pressed={tab === v} onClick={() => { setTab(v); if (v === "Bet") setAuto(false); }}>
              {v}
            </button>
          ))}
        </div>
      </header>
      <div className="pu-panel-grid">
        <div className="pu-amount-controls">
          {bet || pending?.kind === "bet" ? (
            <div className="pu-staked">
              <small>Bet ₹</small>
              <b>{units(bet?.amount ?? pending.amount)}</b>
            </div>
          ) : (
            <div className="pu-step">
              <button
                aria-label="Amount ghatao"
                onClick={() =>
                  setAmount(String(Math.max(1, Number(amount) - 10)))
                }
              >
                −
              </button>
              <input
                aria-label={"Patang " + (index + 1) + " amount in INR"}
                type="number"
                min="1"
                max="10000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <button
                aria-label="Amount badhao"
                onClick={() =>
                  setAmount(String(Math.min(10000, Number(amount) + 10)))
                }
              >
                +
              </button>
            </div>
          )}
          {bet ? (
            <small className="pu-status">
              {bet.target
                ? "Auto utaaro · " + bet.target.toFixed(2) + "x"
                : active
                  ? "Hawa mein"
                  : "Patang taiyar"}
            </small>
          ) : (
            <div className="pu-chips">
              {[10, 50, 100, 500].map((v) => (
                <button key={v} onClick={() => setAmount(String(v))}>
                  {v}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          ref={showExit && won ? undefined : button}
          className="pu-action"
          disabled={showExit || !!pending || !online}
          style={showExit ? {opacity:1, cursor:"default", background:"#24433e", color:"#eafffa"} : pending ? {opacity:1, cursor:"default"} : undefined}
          onPointerDown={event => {
            pointerSent.current = active && event.isPrimary && event.button === 0;
            if (pointerSent.current) act();
          }}
          onClick={event => {
            if (!pointerSent.current || event.detail === 0) act();
            pointerSent.current = false;
          }}
        >
          <strong>{showExit ? (won ? "CASHED OUT" : "EXIT BHEJA") : label}</strong>
          <small>
            {units(
              showExit ? (won ? current.paid : pending.quoteAmount) : active
                ? panelPrize(current,live)
                : bet?.amount || Number(amount),
            )}
          </small>
        </button>
      </div>
      <div className="pu-panel-result">
      {exiting && <small className="pu-status" role="status">Wallet sync…</small>}
      {showExit && won && <button type="button" ref={button} disabled={!online}
        onClick={() => act()} style={{marginTop:6}}>Agli udaan</button>}
      {current && !bet && !exiting && (
        <small className="pu-status">
          {current.status === "won"
            ? "Jeet · " + units(current.paid)
            : s.phase === "cut"
              ? "Dor kat gayi"
              : ""}
        </small>
      )}
      </div>
      {tab === "Auto" && (
        <div className="pu-auto">
          <label>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => enable(e.target.checked)}
            />{" "}
            Auto utaaro
          </label>
          <input
            aria-label="Auto multiplier"
            inputMode="decimal"
            type="number"
            value={target}
            min="1.01"
            step=".01"
            onChange={(e) => setTarget(e.target.value)}
          />
          <span aria-hidden="true">x</span>
          <label className="pu-repeat">
            <input type="checkbox" checked={auto}
              onChange={(e) => { last.current = s.id; setAuto(e.target.checked); }} />
            Repeat next rounds
          </label>
        </div>
      )}
    </article>
  );
}
async function digest(s) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(s),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
function Proofs({ s, seen }) {
  const [id, choose] = useState(""),
    [result, set] = useState("");
  const r = s.history.find((v) => String(v.id) === id) || s.history[0];
  async function verify() {
    try {
      const h = await digest(r.id + "|" + r.seed),
        d = await digest("patang-v1|" + r.id + "|" + r.seed);
      const x = Math.min(
        1000,
        Math.floor(100 / (1 - parseInt(d.slice(0, 13), 16) / 2 ** 52)) / 100,
      );
      set(
        h === r.hash && x === r.x && (!seen[r.id] || seen[r.id] === h)
          ? seen[r.id]
            ? "Pehle dekha hash aur result match hue."
            : "Revealed hash aur result match hue. Is device ne pehle hash record nahi kiya."
          : "Verification failed",
      );
    } catch {
      set("Verification ke liye HTTPS ya localhost kholein.");
    }
  }
  return (
    <>
      <h2>Udaan verify karein</h2>
      <small>Udaan #{s.id} · commitment</small>
      <code>{s.hash}</code>
      <small>Agli udaan #{s.nextId} · commitment</small>
      <code>{s.nextHash}</code>
      {r ? (
        <>
          <label>
            Pichli 50 udaanein
            <select
              value={String(r.id)}
              onChange={(e) => {
                choose(e.target.value);
                set("");
              }}
            >
              {s.history.map((v) => (
                <option value={v.id} key={v.id}>
                  #{v.id} · {v.x.toFixed(2)}x
                </option>
              ))}
            </select>
          </label>
          <small>Server seed</small>
          <code>{r.seed}</code>
          <small>Revealed hash</small>
          <code>{r.hash}</code>
          <button onClick={verify}>Verify #{r.id}</button>
          <p role="status">{result}</p>
        </>
      ) : (
        <p>Pehli udaan ke baad seed milega.</p>
      )}
    </>
  );
}
function Board({ s }) {
  const [tab, set] = useState("Live bets"),
    [sort, setSort] = useState(false),
    board = useRef();
  const rows =
    tab === "Live bets"
      ? s.rows
      : tab === "Meri bets"
        ? s.personal
        : sort
          ? [...s.topX].sort((a, b) => b.x - a.x)
          : s.top;
  return (
    <aside className="pu-board" ref={board}>
      <div className="pu-switch">
        {["Live bets", "Meri bets", "Top"].map((v) => (
          <button
            key={v}
            aria-pressed={tab === v}
            onClick={() => {
              set(v);
              if (innerWidth <= 760)
                board.current.scrollIntoView({ block: "start" });
            }}
          >
            {v}
          </button>
        ))}
      </div>
      <div className="pu-totals">
        <div>
          <b>{s.players}</b>
          <small>khiladi is udaan mein</small>
        </div>
        <div>
          <b>{fmt(s.rows.reduce((n, b) => n + b.paid, 0))}</b>
          <small>kul jeet · INR</small>
        </div>
      </div>
      {tab === "Top" && (
        <button onClick={() => setSort(!sort)}>
          {sort ? "Best multiplier ▾" : "Badi jeet ▾"}
        </button>
      )}
      <div className="pu-table">
        <div className="pu-row head">
          <span>{tab === "Meri bets" ? "UDAAN" : "KHILADI"}</span>
          <span>BET ₹</span>
          <span>X</span>
          <span>JEET ₹</span>
        </div>
        {rows.map((r, i) => (
          <div
            key={i}
            className={
              "pu-row " + (r.mine ? "mine" : "") + " " + (r.paid ? "win" : "")
            }
          >
            <span>
              {tab === "Meri bets" ? (
                "#" + r.round
              ) : (
                <>
                  <i
                    style={{
                      background: ["#ffc175", "#89ccf2", "#ed93b5", "#b1df97"][
                        i % 4
                      ],
                    }}
                  >
                    {r.name.slice(0, 2).toUpperCase()}
                  </i>
                  {r.mine ? r.name + " (aap)" : r.name}
                </>
              )}
            </span>
            <span>{fmt(r.amount)}</span>
            <span>{r.x ? r.x.toFixed(2) + "x" : "—"}</span>
            <span>
              {r.paid
                ? fmt(r.paid)
                : r.status === "lost"
                  ? "0"
                  : r.status === "cancelled"
                    ? "↩"
                    : "—"}
            </span>
          </div>
        ))}
        {!rows.length && (
          <p className="pu-empty">
            {tab === "Live bets"
              ? "Is udaan ki pehli patang aap udao."
              : tab === "Meri bets"
                ? "Aapki settled bets yahan dikhengi."
                : "Pehli jeet ke baad ranking dikhegi."}
          </p>
        )}
      </div>
    </aside>
  );
}
export default function PatangGame({ onExit }) {
  const [fee,setFee]=useState(0);
  useEffect(()=>{
    let active=true;
    const load=()=>api('/game-fees').then(r=>{if(active)setFee(r.flightFees?.patang||0);}).catch(()=>{});
    load();const timer=setInterval(load,60000);window.addEventListener('focus',load);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('focus',load);};
  },[]);
  const [audio] = useState(createPatangAudio);
  // Public results are supplied by the server; do not persist a second copy.
  useEffect(() => {
    try { localStorage.removeItem("patang-public-history"); } catch { /* Storage may be unavailable. */ }
  }, []);

  const [s, set] = useState(null),
    [online, net] = useState(false),
    [toast, say] = useState(""),
    [modal, open] = useState(""),
    [sound, mute] = useState(audio.enabled);
  const seen = useRef({}),
    seq = useRef(0),
    applied = useRef(0),
    timer = useRef(),
    mounted = useRef(true),

    last = useRef("");
  const notify = useCallback((msg) => {
    say(msg);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => say(""), 3500);
  }, []);
  const latest = useRef(null);
  const fastSocket = useRef(false);
  const reading = useRef(null), subscribed = useRef(false), actions = useRef(0);
  const lastRead = useRef(0);
  const accept = useCallback((v,n,t) => {
      if (!mounted.current) return false;
      const prev = latest.current;
      if (prev && ((v.revision ?? 0) < (prev.revision ?? 0) ||
          ((v.revision ?? 0) === (prev.revision ?? 0) &&
          (v.now < prev.now || (v.now === prev.now && n <= applied.current))))) return false;
      if (!v.personal) v.personal = prev?.personal || [];
      if (prev?.id === v.id && prev.phase === "cut" && v.phase !== "cut") {
        v = {...v, phase:"cut", crash:prev.crash, nextRoundAt:prev.nextRoundAt, history:prev.history};
      }
      latest.current = v;
      applied.current = n;
      v.anchor = performance.now();
      if (v.phase !== "cut") seen.current[v.id] ??= v.hash;
      seen.current[v.nextId] ??= v.nextHash;
      delete seen.current[v.id - 101];
      const key = v.id + v.phase;
      audio.round(v.phase,elapsed(v),Boolean(last.current && key !== last.current));
      last.current = key;
      set(v);
      net(true);
      return true;
  }, [audio]);
  const refresh = useCallback(() => {
    const socket = connectSocket(), socketId = socket?.id || "";
    if (reading.current?.id === socketId) return reading.current.task;
    const n = ++seq.current, t = performance.now();
    const run = async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      try {
        const response = await fetch("/api/patang" + (socketId ? "?socket="+encodeURIComponent(socketId) : ""), {
          credentials:"same-origin", cache:"no-store", signal:controller.signal
        });
        const v = await response.json();
        if (!response.ok) throw Error(v.message || "Udaan se dobara jud rahe hain");
        if (!mounted.current) return;
        if (socketId === (socket?.id || "")) {
          fastSocket.current = v.socketActions === true;
          subscribed.current = !!socketId && v.stream === true;
          lastRead.current = performance.now();
        }
        accept(v,n,t);
      } catch(e) {
        if (mounted.current && n === seq.current) {
          subscribed.current=false; net(false);notify(e.message);
        }
      } finally {
        clearTimeout(timeout);
        if(reading.current?.n === n) reading.current=null;
      }
    };
    const task = run();reading.current={id:socketId,n,task};return task;
  }, [notify,accept]);
  useEffect(() => {
    mounted.current = true;
    const socket = connectSocket();
    const watch = () => { subscribed.current=false;refresh(); };
    const disconnected = () => { subscribed.current=false;lastRead.current=0; };
    const account = frame => {
      if (mounted.current) accept(frame, ++seq.current, performance.now());
    };
    const onCut = frame => {
      const prev = latest.current;
      if (!prev || frame.id !== prev.id || prev.phase === "cut") return;
      accept({...prev,...frame},++seq.current,performance.now());
    };
    socket.on("patang:cut", onCut);
    socket.on("patang:account", account);
    const table = frame => {
      if (document.hidden || !mounted.current) return;
      const prev=latest.current;
      if (!prev || frame.revision < prev.revision) return;
      if (frame.handStamp !== prev.handStamp) {
        if (prev.id === frame.id && frame.phase === "cut") {
          accept({...prev,...frame,handStamp:prev.handStamp},++seq.current,performance.now());
        }
        if (frame.phase === "cut" || !actions.current || prev.id !== frame.id) refresh();
        return;
      }
      accept({...prev,...frame},++seq.current,performance.now());
    };
    socket.on("connect", watch);socket.on("disconnect",disconnected);socket.on("patang:table",table);
    refresh();
    let lastRecovery = -Infinity;
    const t = setInterval(() => {
      if (document.hidden) return;
      const v = latest.current;
      const now = performance.now();
      const serverNow = v ? v.now + now - v.anchor : 0;
      if (v?.phase === "cut" && serverNow >= (v.nextRoundAt ?? v.now + 3000) + 350 &&
          now - lastRecovery >= 2500) {
        lastRecovery = now;
        refresh();
        return;
      }
      const interval=subscribed.current && socket.connected ? 30000 : 2000;
      if(performance.now()-lastRead.current >= interval)refresh();
    },1000);
    const breeze = setInterval(audio.sync,350);
    const visibility = () => {audio.sync();if(!document.hidden)refresh();};
    document.addEventListener("visibilitychange",visibility);
    window.addEventListener("pointerdown",audio.unlock);
    window.addEventListener("touchend",audio.unlock);
    window.addEventListener("click",audio.unlock);
    window.addEventListener("keydown",audio.unlock);
    const off = () => {
      net(false);
      audio.round("offline",0,false);
      notify("Connection toot gaya");
    };
    window.addEventListener("offline", off);
    window.addEventListener("online", refresh);
    return () => {
      mounted.current = false;
      applied.current = ++seq.current;
      clearInterval(t);
      clearTimeout(timer.current);
      socket.off("patang:cut", onCut);
      socket.off("patang:account", account);
      socket.off("connect", watch);
      socket.off("disconnect",disconnected);socket.off("patang:table",table);
      socket.emit("patang:leave");
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", off);
      clearInterval(breeze);
      document.removeEventListener("visibilitychange",visibility);
      window.removeEventListener("pointerdown",audio.unlock);
      window.removeEventListener("touchend",audio.unlock);
      window.removeEventListener("click",audio.unlock);
      window.removeEventListener("keydown",audio.unlock);
      audio.close();
    };
  }, [refresh, notify]);
  useEffect(() => {
    const close = (e) => {
      if (e.key === "Escape") open("");
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  async function submit(cmd) {
    actions.current++;
    try {
      const body = { ...cmd, fast:true, key: crypto.randomUUID() };
      audio.play("tap");
      const sent = performance.now();
      const socket = connectSocket();
      const res = fastSocket.current && subscribed.current && socket?.connected
        ? await sendPatangAction(socket, body)
        : await api("/patang", body);
      notify(res.message.replace(/([\d,.]+) coins?\b/gi, "₹$1"));
      audio.play(cmd.kind);
      if (res.snapshot) {
        if (!accept(res.snapshot, ++seq.current, sent) && latest.current?.handStamp !== res.snapshot.handStamp) void refresh();
      }
      else await refresh();
      return true;
    } catch (e) {
      notify(e.message);
      audio.play("error");
      void refresh();
      return false;
    } finally { actions.current--; }
  }
  function soundToggle() { mute(audio.toggle()); }
  return (
    <main className="pu">
      <header className="pu-header">
        <div className="pu-brand">
          <i />
          <div>
            <strong>
              <em>Patang</em> Udaan
            </strong>
            <small>BY STARPLAYERS</small>
          </div>
        </div>
        <div className="pu-tools">
          <b className="pu-wallet">
            {s ? inr(s.coins) : "…"} <small>INR</small>
          </b>
          <button
            className="pu-wide"
            aria-label="Udaan verify karein"
            onClick={() => open("fair")}
          >
            ⓘ
          </button>
          <button aria-pressed={sound} aria-label={sound ? "Sound on" : "Sound off"} onClick={soundToggle}>
            {sound ? "♫" : "♩"}
          </button>
          <button aria-label="Game menu" onClick={() => open("menu")}>
            ☰
          </button>
        </div>
      </header>
      {s ? (
        <div className="pu-layout">
          <Board s={s} />
          <section className="pu-main">
            <div className="pu-history">
              <div>
                {s.history.slice(0, 50).map((r) => (
                  <span className={tint(r.x)} key={r.id}>
                    {r.x.toFixed(2)}x
                  </span>
                ))}
                {!s.history.length && <small>Pehli udaan</small>}
              </div>
              <button aria-label="Round history" onClick={() => open("fair")}>
                ↺
              </button>
            </div>
            <Flight s={s} online={online} submit={submit} modal={modal} />
            <footer className="pu-foot">
              <span>
                {s.unit === "coins" ? "Practice wallet · INR" : "StarPlayers wallet · INR"}{fee>0&&" · Profit commission "+fee+"%"}
              </span>
              <button onClick={() => open("fair")}>
                Provably fair kaise kaam karta hai
              </button>
            </footer>
          </section>
        </div>
      ) : (
        <section aria-label="Pichli udaanein">
          <p className="pu-empty">Live udaan se jud rahe hain…</p>
        </section>
      )}
      {toast && (
        <div role="status" className="pu-toast">
          {toast}
        </div>
      )}
      {modal && (
        <div className="pu-backdrop" onClick={() => open("")}>
          <section
            className="pu-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Game options"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="pu-close"
              autoFocus
              aria-label="Close"
              onClick={() => open("")}
            >
              ×
            </button>
            {modal === "fair" && s ? (
              <Proofs s={s} seen={seen.current} />
            ) : (
              <>
                <h2>Patang Udaan</h2>
                <p>
                  Dor katne se pehle cash out karein. Space se Patang 1 aur
                  Shift + Space se Patang 2 ka action hota hai.
                </p>
                <button onClick={soundToggle}>
                  Sound {sound ? "on" : "off"}
                </button>
                <button onClick={() => open("fair")}>
                  Round history aur verification
                </button>
                <button onClick={onExit}>← StarPlayers lobby</button>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
