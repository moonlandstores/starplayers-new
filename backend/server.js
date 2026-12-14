'use strict';
require('dotenv').config();
const express = require('express');
const { adminRoutes, validId } = require('./practice-admin');
const { createOwnerAuth, ownerPrincipal } = require('./owner-auth');
const { createStaffSessions } = require('./staff-sessions');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);

const hash = (v) => crypto.createHash('sha256').update(v).digest('hex');
const random = () => crypto.randomBytes(32).toString('base64url');
const now = () => Date.now();
const fail = (status, message) => Object.assign(new Error(message), { status });
const emailOf = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
const phoneOf = (v) => (typeof v === 'string' ? v : '');
const validPhone = (v) => typeof v === 'string' && /^[0-9]{10}$/.test(v);
const idOf = (v) => (typeof v === 'string' ? v.trim().toUpperCase() : '');
const validEmail = (v) => v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const key = (kind, value) => `unique/${kind}_${hash(value)}`;
const userPath = (id) => `players/${id}`;
const sessionPath = (token) => `sessions/${hash(token)}`;
const publicUser = (u) => ({
  _id: u.id,
  username: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  mode: 'practice',
});

const AVIATOR_WAIT_MS = 5900;
const AVIATOR_CRASH_HOLD_MS = 2900;
const {RATE, LEGACY_RATE, multiplierAt: aviatorCurve, crossingMs} = require('./aviator-speed');
const AVIATOR_MAX_FLIGHT_MS = 60000;
const AVIATOR_ROUND_LIMIT = 100;
const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;


function sampleAviatorCrashPoint() {
  const r = crypto.randomBytes(4).readUInt32BE(0) / 4294967296;
  return round2(Math.max(1.0, Math.min(AVIATOR_ROUND_LIMIT, Math.floor(97 / (1 - r)) / 100)));
}

function attachAviatorSocket(io) {
  const streamId = crypto.randomUUID();
  const room = "aviator:live:v2";
  const startTs = now();
  let roundId = 1;
  let phase = 'waiting';
  let phaseStarted = startTs;
  let phaseEnds = startTs + AVIATOR_WAIT_MS;
  let crashPoint = sampleAviatorCrashPoint();
  let multiplier = 1;
  let history = [];

  function currentMultiplier(ts = now()) {
    if (phase === 'waiting') return 1;
    if (phase === 'crashed') return crashPoint;
    const elapsed = Math.max(0, (ts - phaseStarted) / 1000);
    return Math.min(crashPoint, aviatorCurve(elapsed));
  }

  function snapshot(ts = now()) {
    return {
      phase,
      roundId,
      multiplier: currentMultiplier(ts),
      streamId,
      crashPoint: phase === "crashed" ? crashPoint : null,
      phaseStarted,
      phaseEnds,
      serverNow: ts,
      serverTime: ts,
      history,
      playersOnline: io.engine?.clientsCount || 0,
    };
  }

  function broadcast(ts = now()) {
    const round = snapshot(ts);
    io.emit('aviator:state', round);
    io.to(room).emit('aviator:live:state', round);
  }

  io.on('connection', (socket) => {
    socket.on('aviator:live:watch', () => {
      socket.join(room);
      socket.emit('aviator:live:state', snapshot());
    });
    socket.on('aviator:live:leave', () => socket.leave(room));
    socket.on('aviator:watch', () => {
      socket.emit('aviator:state', snapshot(now()));
    });
  });

  const timer = setInterval(() => {
    const ts = now();
    if (phase === 'waiting') {
      multiplier = 1;
      if (ts >= phaseEnds) {
        phase = 'flying';
        phaseStarted = ts;
        phaseEnds = ts + AVIATOR_MAX_FLIGHT_MS;
        crashPoint = sampleAviatorCrashPoint();
        multiplier = 1;
        broadcast(ts);
      } else {
        io.to(room).emit('aviator:live:state', snapshot(ts));
      }
      return;
    }

    if (phase === 'flying') {
      const elapsed = (ts - phaseStarted) / 1000;
      const nextMult = aviatorCurve(elapsed);
      multiplier = Math.min(crashPoint, nextMult);
      if (nextMult >= crashPoint || elapsed >= AVIATOR_MAX_FLIGHT_MS / 1000) {
        phase = 'crashed';
        phaseStarted = ts;
        phaseEnds = ts + AVIATOR_CRASH_HOLD_MS;
        multiplier = crashPoint;
        history = [{ id: roundId, mult: crashPoint }, ...history].slice(0, 25);
        broadcast(ts);
      } else {
        io.to(room).emit('aviator:live:state', snapshot(ts));
      }
      return;
    }

    if (phase === 'crashed' && ts >= phaseEnds) {
      roundId += 1;
      phase = 'waiting';
      phaseStarted = ts;
      phaseEnds = ts + AVIATOR_WAIT_MS;
      multiplier = 1;
      crashPoint = sampleAviatorCrashPoint();
      broadcast(ts);
    }
  }, 100);

  timer.unref?.();
}

// The same persisted round drives the socket and the authenticated cash APIs.
function cashAviator({app,store,wrap,auth,rate}) {
  const {cashWalletPath,debitGameEntry,settleGameEntry}=require('./game-wallet');
  const current='aviatorClock/current';
  let cached;
  function schedule(roundId, streamId, start) {
    const crash=sampleAviatorCrashPoint(), takeoff=start+AVIATOR_WAIT_MS;
    // Match the first millisecond where aviatorCurve rounds up to crash.
    const end=takeoff+Math.min(AVIATOR_MAX_FLIGHT_MS,crossingMs(crash));
    return {roundId,streamId,rate:RATE,start,takeoff,end,until:end+AVIATOR_CRASH_HOLD_MS,crash};
  }
  async function clock() {
    if(cached && now()<cached.until) return cached;
    cached=await store.tx(async t=>{
      const old=await t.get(current), ts=now();
      if(old && ts<old.until) return old;
      const next=schedule((old?.roundId||0)+1,old?.streamId||crypto.randomUUID(),ts);
      next.history=old?[{id:old.roundId,mult:old.crash},...old.history].slice(0,25):[];
      t.set(current,next);
      return next;
    });
    return cached;
  }
  function snapshot(r,ts) {
    const phase=ts<r.takeoff?'waiting':ts<r.end?'flying':'crashed';
    return {phase,roundId:r.roundId,streamId:r.streamId,serverNow:ts,serverTime:ts,
      phaseStarted:phase==='waiting'?r.start:phase==='flying'?r.takeoff:r.end,
      phaseEnds:phase==='waiting'?r.takeoff:phase==='flying'?r.takeoff+(r.rate==null?22000:AVIATOR_MAX_FLIGHT_MS):r.until,
      multiplier:phase==='waiting'?1:phase==='crashed'?r.crash:aviatorCurve((ts-r.takeoff)/1000,r.rate??LEGACY_RATE),
      crashPoint:phase==='crashed'?r.crash:null,
      history:phase==='crashed'?[{id:r.roundId,mult:r.crash},...r.history].slice(0,25):r.history};
  }
  function identity(uid,roundId,panel) {
    if(!Number.isSafeInteger(roundId)||roundId<1||![1,2].includes(panel)) throw fail(400,'Invalid round or panel');
    const betId=roundId+'-'+panel;
    return {playerId:uid,game:'aviator',roundId:String(roundId),betId};
  }
  let sockets;
  const accountRoom = uid => 'cash:aviator:account:' + uid;
  async function commitAccountChange(uid, transaction) {
    const result = await store.tx(transaction);
    if (result.changed) sockets?.to(accountRoom(uid)).emit('aviator:cash:changed');
    return result.receipt;
  }
  const ticketPath=e=>'aviatorTickets/'+e.playerId+':'+e.betId;
  const taskPath=e=>'aviatorPending/'+e.playerId+':'+e.betId;
  const post=(name,fn)=>app.post('/api/cash/aviator/'+name,wrap(auth),rate(100,60000),wrap(async(req,res)=>{
    res.json(await fn(req.player.id,req.body||{}));
  }));
  post('bet',async(uid,body)=>{
    const e=identity(uid,body.roundId,body.panel);
    const stakePaise=body.stakePaise, target=body.autoTargetHundredths??null;
    if(!Number.isSafeInteger(stakePaise)||stakePaise<=0||
        (target!==null&&(!Number.isSafeInteger(target)||target<=100))) throw fail(400,'Invalid stake or target');
    await clock();
    return commitAccountChange(uid,async t=>{
      const [prior,r,u,settings]=await Promise.all([t.get(ticketPath(e)),t.get(current),t.get(userPath(uid)),t.get('settings/practice')]);
      if(prior) {
        if(prior.stakePaise!==stakePaise||prior.target!==target) throw fail(409,'Panel already used');
        return {receipt:prior.entryReceipt};
      }
      if(!u?.password||u.suspended||u.archived||!u.firstCashDeposit||settings?.games?.aviator===false)
        throw fail(403,'Cash game unavailable');
      if(r?.roundId!==body.roundId||now()>=r.takeoff) throw fail(409,'Betting closed');
      const dueAt=target!==null && target<Math.round(r.crash*100)
        ?r.takeoff+crossingMs(target/100,r.rate??LEGACY_RATE):r.end;
      const entryReceipt=await debitGameEntry(t,{...e,stakePaise,feePercent:settings?.flightFees?.aviator||0,autoTargetHundredths:target});
      t.set(ticketPath(e),{...e,stakePaise,target,dueAt,rate:r.rate??LEGACY_RATE,takeoff:r.takeoff,end:r.end,entryReceipt});
      t.set(taskPath(e),{...e,dueAt});
      t.set(cashWalletPath(uid)+'/aviator/panel'+body.panel,{ticket:ticketPath(e)});
      return {receipt:entryReceipt,changed:true};
    });
  });
  async function settle(e,manual) {
    return commitAccountChange(e.playerId,async t=>{
      const ticket=await t.get(ticketPath(e));
      if(!ticket) throw fail(404,'Bet not found');
      if(ticket.receipt) return {receipt:ticket.receipt};
      const ts=now();
      if(ts<ticket.takeoff || (!manual && ts<ticket.dueAt)) throw fail(409,'Settlement not due');
      let multiplierHundredths;
      if(ts>=ticket.dueAt && ticket.dueAt<ticket.end) multiplierHundredths=ticket.target;
      else if(ts<ticket.end && manual) multiplierHundredths=Math.round(100*aviatorCurve((ts-ticket.takeoff)/1000,ticket.rate??LEGACY_RATE));
      const kind=multiplierHundredths?'payout':'loss';
      const receipt=await settleGameEntry(t,{...e,kind,multiplierHundredths});
      t.set(ticketPath(e),{...ticket,receipt});
      if(kind==='payout') t.set(cashWalletPath(e.playerId)+'/aviator/lastPayout',receipt);
      t.delete(taskPath(e));
      return {receipt,changed:true};
    });
  }
  post('cashout',(uid,b)=>settle(identity(uid,b.roundId,b.panel),true));
  app.get('/api/cash/state',wrap(auth),wrap(async(req,res)=>{
    res.set('Cache-Control','no-store');
    const uid=req.player.id, wp=cashWalletPath(uid);
    const panels=await Promise.all([1,2].map(async panel=>{
      const ref=await store.get(wp+'/aviator/panel'+panel);
      if(!ref)return null;
      const ticket=await store.get(ref.ticket);
      if(!ticket)return null;
      let receipt=ticket.receipt;
      if(!receipt && now()>=ticket.dueAt) receipt=await settle(ticket,false);
      return {roundId:ticket.roundId,betId:ticket.betId,target:ticket.target,entryReceipt:ticket.entryReceipt,receipt:receipt||null};
    }));
    const [wallet,lastPayout]=await Promise.all([store.get(wp),store.get(wp+'/aviator/lastPayout')]);
    res.json({cashPaise:wallet?.cashPaise??0,bonusPaise:wallet?.bonusPaise??0,heldPaise:wallet?.heldPaise??0,
      panels,lastPayout:lastPayout||null,round:snapshot(await clock(),now())});
  }));
  app.get('/api/cash/history',wrap(auth),wrap(async(req,res)=>{
    res.json(await store.list(cashWalletPath(req.player.id)+'/ledger',{limit:100,sort:'at'}));
  }));
  return function attach(io) {
    sockets = io;
    let ticking=false,working=false, published='';
    async function tick() {
      if(ticking)return;
      ticking=true;
      try {
        const r=await clock(), data={...snapshot(r,now()),playersOnline:io.engine?.clientsCount||0};
        io.to('aviator:live:v2').emit('aviator:live:state',data);
        const key=data.roundId+':'+data.phase;
        if(published!==key){io.emit('aviator:state',data);published=key;}
      } catch(err){console.error('Round clock:',err.message);} finally{ticking=false;}
    }
    async function drain() {
      if(working)return;
      working=true;
      try {
        const pending=await store.dueAviator(now());
        await Promise.all(pending.map(ticket=>settle(ticket,false)));
      } catch(err){console.error('Aviator settlement:',err.message);} finally{working=false;}
    }
    io.on('connection',socket=>{
      // Authenticate the handshake cookie before subscribing to account changes.
      const request = {headers: socket.handshake.headers};
      auth(request, null, async () => {
        if (!socket.connected) return;
        await socket.join(accountRoom(request.player.id));
        socket.emit('aviator:cash:changed');
      }).catch(() => {});
      async function watch(event) {
        try {const r=await clock();socket.emit(event,{...snapshot(r,now()),playersOnline:io.engine?.clientsCount||0});}
        catch(err){console.error('Round snapshot:',err.message);}
      }
      socket.on('aviator:live:watch',()=>{socket.join('aviator:live:v2');watch('aviator:live:state');});
      socket.on('aviator:live:leave',()=>socket.leave('aviator:live:v2'));
      socket.on('aviator:watch',()=>watch('aviator:state'));
    });
    const timers=[setInterval(tick,100),setInterval(drain,500)];
    for(const timer of timers)timer.unref?.();
    io.httpServer?.once('close',()=>timers.forEach(clearInterval));
    tick();drain();
  };
}

async function passwordHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}

async function checkPassword(password, stored) {
  const [salt, h] = stored.split(':');
  const got = await scrypt(password, salt, 64);
  return crypto.timingSafeEqual(got, Buffer.from(h, 'hex'));
}

function firestoreStore() {
  const { initializeApp, cert, applicationDefault } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const credential = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
    ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON))
    : applicationDefault();
  const db = getFirestore(initializeApp({ credential }));
  const {page,factoryReset,guard,guardData}=require('./admin-storage').adminStorage(db);
  const guarded=fn=>db.runTransaction(async t=>{const [,result]=await Promise.all([guard(t),fn(t)]);return result;});
  return {page,factoryReset,
    dailyCashBets: async (start,end) => {
      const snap=await db.collectionGroup('bets').where('settlementReceipt.at','>=',start).where('settlementReceipt.at','<',end).select('playerId','game','betId','status','stakePaise','settlementReceipt').get();
      return snap.docs.filter(doc=>{const p=doc.ref.path.split('/');const b=doc.data();return p.length===4&&p[0]==='cashWallets'&&p[1]===b.playerId&&p[2]==='bets'&&p[3]===b.game+':'+b.betId;}).map(doc=>doc.data());
    },
    dueAviator: async ts => (await db.collection('aviatorPending').where('dueAt','<=',ts).limit(200).get()).docs.map(doc=>doc.data()),
    count: async (collection, { field, value }) =>
      (await db.collection(collection).where(field, '==', value).count().get()).data().count,
    list: async (collection, { field, value, limit = 100, sort } = {}) => {
      let q = db.collection(collection);
      if (field) q = q.where(field, '==', value);
      if (sort) q = q.orderBy(sort, 'desc');
      const snap = await q.limit(limit).get();
      return snap.docs.map((d) => ({ ...d.data(), docId: d.id }));
    },
    get: async (p) => (await db.doc(p).get()).data(),
    set: (p, v) => guarded(t=>{t.set(db.doc(p),v);}),
    delete: (p) => guarded(t=>{t.delete(db.doc(p));}),
    // Chicken actions begin with getMany: include the reset marker in the same batch.
    txChicken: (fn) => db.runTransaction(async t=>{
      let guardedRead=false;
      const ensure=()=>{if(!guardedRead)throw Error('Chicken transaction must read reset marker first');};
      const result=await fn({
        getMany:async paths=>{
          const [reset,...docs]=await t.getAll(db.doc('_starplayersControl/reset'),...paths.map(p=>db.doc(p)));
          await guardData(reset.data()); guardedRead=true;
          return docs.map(doc=>doc.data());
        },
        get:async p=>{ensure();return (await t.get(db.doc(p))).data();},
        set:(p,v)=>{ensure();t.set(db.doc(p),v);},
      });
      ensure();return result;
    }),
    tx: (fn) =>
      guarded((t) =>
        fn({
          get: async (p) => (await t.get(db.doc(p))).data(),
          getMany: async (paths) => {
            const docs = await t.getAll(...paths.map(p => db.doc(p)));
            return docs.map(doc => doc.data());
          },
          set: (p, v) => t.set(db.doc(p), v),
          delete: (p) => t.delete(db.doc(p)),
        })
      ),
  };
}

async function sendMail({ to, id, token, kind }, origin) {
  const content = require('./account-email').accountEmail({ id, token, kind }, origin);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], ...content }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`Mail provider rejected request (${response.status})`);
}

function createApp({
  store,
  mail,
  origin = 'http://localhost:5173',
  secure = false,
  adminEmails = [],
  superadminPassword = '',
  localReset = false,
  dist = path.resolve(__dirname, '../frontend/dist'),
}) {
  const minPasswordLength = 6;
  const app = express();
  app.disable('x-powered-by');
  if (secure) app.set('trust proxy', 1);

  const normalJson = express.json({ limit: '16kb' });
  const bannerJson = express.json({ limit: '950kb' });
  const supportJson = express.json({ limit: '370kb' });
  app.use((req, res, next) =>
    (req.method === 'POST' && ['/api/support/message','/api/admin/support/message'].includes(req.path) ? supportJson : req.method === 'POST' && req.path === '/api/admin/banners' ? bannerJson : normalJson)(req, res, next)
  );

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
    });
    if (req.path.startsWith('/api/')) {
      res.set('Cache-Control', 'no-store');
      if (
        !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
        req.get('origin') &&
        req.get('origin') !== origin
      ) {
        return res.status(403).json({ message: 'Origin rejected' });
      }
    }
    next();
  });

  const buckets = new Map();
  function rate(limit, windowMs) {
    return (req, res, next) => {
      const t = now();
      const k = `${req.path==='/api/patang'?req.method+' ':''}${req.path}:${
        (req.path.startsWith('/api/board-live/') || req.path.startsWith('/api/chicken/') || req.path.startsWith('/api/roulette/') || req.path==='/api/patang') && req.player?.id ? req.player.id : req.ip
      }`;
      if (buckets.size > 10000) {
        for (const [bk, bv] of buckets) if (bv.until <= t) buckets.delete(bk);
      }
      if (buckets.size > 20000) return res.status(429).json({ message: 'Try again later' });
      let b = buckets.get(k);
      if (!b || b.until <= t) {
        b = { count: 0, until: t + windowMs };
        buckets.set(k, b);
      }
      if (++b.count > limit) return res.status(429).json({ message: 'Too many requests. Try later.' });
      next();
    };
  }

  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const cookieName = 'starplayers_session';
  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure, path: '/' };
  function cookie(req) {
    return (req.headers.cookie || '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(cookieName + '='))
      ?.slice(cookieName.length + 1) || '';
  }

  async function readSession(req) {
    const token = cookie(req);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw fail(401, 'Login required');
    const session = await store.get(sessionPath(token));
    if (!session || session.expires <= now()) throw fail(401, 'Session expired');
    return {token, session};
  }
  async function auth(req, res, next) {
    const {token, session} = await readSession(req);
    const u = await store.get(userPath(session.id));
    if (!u || u.version !== session.version || !u.password || u.suspended || u.archived) {
      throw fail(401, 'Session expired');
    }
    req.player = u;
    if (now()-(u.lastSeenAt||0)>60000) {
      store.tx(async t=>{
        const latest=await t.get(userPath(u.id));
        if(latest && now()-(latest.lastSeenAt||0)>60000)t.set(userPath(u.id),{...latest,lastSeenAt:now()});
      }).catch(()=>{});
    }
    req.sessionToken = token;
    next();
  }

  const owner = createOwnerAuth(superadminPassword);
  const ownerCookie = 'starplayers_owner';
  const ownerOptions = { ...cookieOptions, path: '/api/admin' };
  const ownerToken = (req) =>
    (req.headers.cookie || '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(ownerCookie + '='))
      ?.slice(ownerCookie.length + 1) || '';

  const staff = createStaffSessions({ store });
  const staffCookie = 'starplayers_staff';
  const staffToken = (req) =>
    (req.headers.cookie || '')
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith(staffCookie + '='))
      ?.slice(staffCookie.length + 1) || '';

  async function adminAuth(req, res, next) {
    if (owner.valid(ownerToken(req))) {
      req.player = ownerPrincipal();
      return next();
    }
    const u = await staff.resolve(staffToken(req));
    if (!u) throw fail(401, 'Admin sign-in required');
    req.player = u;
    return next();
  }

  app.post(
    '/api/admin/login',
    rate(8, 900000),
    wrap(async (req, res) => {
      const token = owner.login(req.body?.password);
      owner.logout(ownerToken(req));
      staff.revoke(staffToken(req));
      res
        .cookie(ownerCookie, token, { ...ownerOptions, maxAge: owner.lifetime })
        .clearCookie(staffCookie, ownerOptions)
        .json({ role: 'superadmin' });
    })
  );

  app.post(
    '/api/admin/staff-login',
    rate(8, 900000),
    wrap(async (req, res) => {
      const identifier = String(req.body?.identifier || '').trim();
      const password = req.body?.password;
      if (
        !identifier ||
        identifier.length > 254 ||
        typeof password !== 'string' ||
        password.length < 1
      ) {
        throw fail(401, 'Invalid admin credentials');
      }
      let id = idOf(identifier);
      if (validEmail(emailOf(identifier))) id = (await store.get(key('email', emailOf(identifier))))?.id;
      else if (validPhone(identifier)) {
        id =
          (await store.get(key('phone', identifier)))?.id ||
          (await store.get(key('phone', '+91' + identifier)))?.id;
      }
      const u = validId(id) ? await store.get(userPath(id)) : null;
      const ok = await checkPassword(password, u?.password || (await dummy));
      if (!ok || !u?.password || u.suspended || u.archived || u.staffRole !== 'admin') {
        throw fail(401, 'Invalid admin credentials');
      }
      const token = staff.issue(u);
      staff.revoke(staffToken(req));
      owner.logout(ownerToken(req));
      res
        .cookie(staffCookie, token, { ...ownerOptions, maxAge: staff.lifetime })
        .clearCookie(ownerCookie, ownerOptions)
        .json({ role: 'admin' });
    })
  );

  app.post('/api/admin/logout', wrap(async (req, res) => {
    owner.logout(ownerToken(req));
    staff.revoke(staffToken(req));
    res.clearCookie(ownerCookie, ownerOptions);
    res.clearCookie(staffCookie, ownerOptions).json({ ok: true });
  }));

  app.use('/api/admin', wrap(adminAuth));
  app.get('/api/health', (_, res) =>
    res.json({ ok: true, mode: cashEnabled ? 'cash-enabled' : 'practice', realMoney: cashEnabled, roulettePractice: rouletteMode !== 'disabled', rouletteWallet: rouletteMode==='hosted'?'isolated':rouletteMode==='local'?'shared':null, minPasswordLength })
  );

  app.post(
    '/api/register',
    rate(8, 3600000),
    wrap(async (req, res) => {
      const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
      const email = emailOf(req.body.email);
      const phone = phoneOf(req.body.phone);
      if (name.length < 2 || name.length > 80 || !validEmail(email) || !validPhone(phone)) {
        throw fail(400, 'Enter name, valid email and exactly 10 mobile digits (no country code).');
      }
      const id = String(crypto.randomInt(1000000, 10000000));
      const token = random();
      const referrerId = idOf(req.body.referrerId);
      if (referrerId && !validId(referrerId)) throw fail(400, 'Invalid referral code');

      await store.tx(async (t) => {
        const [e, p, legacyPhone, existing] = await Promise.all([
          t.get(key('email', email)),
          t.get(key('phone', phone)),
          t.get(key('phone', '+91' + phone)),
          t.get(userPath(id)),
        ]);
        const ref = referrerId ? await t.get(userPath(referrerId)) : null;
        if (referrerId && (!ref?.password || ref.suspended)) throw fail(400, 'Referral code not available');
        if (e || p || legacyPhone) {
          throw fail(409, 'Email or mobile is already registered. Use Forgot Password.');
        }
        if (existing) throw fail(503, 'Please retry registration.');
        t.set(userPath(id), {
          id,
          name,
          email,
          phone,
          accessPolicy: 2,
          password: null,
          version: 0,
          referrerId: referrerId || null,
          topups: 0,
          bonus: 0,
          activated: false,
          qualified: false,
          resetHash: hash(token),
          resetExpires: now() + 1800000,
          createdAt: now(),
        });
        t.set(key('email', email), { id });
        t.set(key('phone', phone), { id });
      });

      try {
        await mail({ to: email, id, token, kind: 'setup' }, origin);
      } catch (e) {
        console.error('Registration email failed:', e.message);
        throw fail(503, 'Account created but email delivery failed. Use Forgot Password to resend.');
      }
      res.status(201).json({ message: 'Account created. Check your email for User ID and password setup link.' });
    })
  );

  app.post(
    '/api/forgot-password',
    rate(8, 3600000),
    wrap(async (req, res) => {
      const email = emailOf(req.body.email);
      if (!validEmail(email)) throw fail(400, 'Enter a valid email.');
      const token = random();
      const u = await store.tx(async (t) => {
        const index = await t.get(key('email', email));
        if (!index) return null;
        const player = await t.get(userPath(index.id));
        if (!player || player.archived) return null;
        if (player.resetRequestedAt && now() - player.resetRequestedAt < 60000) return null;
        t.set(userPath(player.id), {
          ...player,
          resetHash: hash(token),
          resetExpires: now() + 1800000,
          resetRequestedAt: now(),
        });
        return player;
      });
      if (u) {
        try {
          await mail({ to: email, id: u.id, token, kind: u.password ? 'reset' : 'setup' }, origin);
        } catch (e) {
          console.error('Reset email failed:', e.message);
        }
      }
      res.json({ message: 'If the account exists, a password link will be sent. Check your inbox and spam.' });
    })
  );

  app.post(
    '/api/reset-password',
    rate(15, 900000),
    wrap(async (req, res) => {
      const id = idOf(req.body.id);
      const token = req.body.token;
      const password = req.body.password;
      if (
        !validId(id) ||
        typeof token !== 'string' ||
        !/^[A-Za-z0-9_-]{43}$/.test(token) ||
        typeof password !== 'string' ||
        password.length < minPasswordLength
      ) {
        throw fail(400, `Invalid link or password. Use at least ${minPasswordLength} characters.`);
      }
      const digest = await passwordHash(password);
      await store.tx(async (t) => {
        const u = await t.get(userPath(id));
        if (!u || u.archived || u.resetHash !== hash(token) || u.resetExpires <= now()) {
          throw fail(400, 'Link expired or invalid. Request a new link.');
        }
        t.set(userPath(id), {
          ...u,
          password: digest,
          version: u.version + 1,
          resetHash: null,
          resetExpires: 0,
          verifiedAt: now(),
        });
      });
      res.json({ message: 'Password saved. Sign in using mobile, User ID or email.' });
    })
  );

  const dummy = passwordHash('dummy-not-a-real-user-password');
  app.post(
    '/api/login',
    rate(15, 900000),
    wrap(async (req, res) => {
      const identifier = String(req.body.username || '').trim();
      const password = req.body.password;
      if (typeof password !== 'string' || identifier.length > 254) {
        throw fail(401, 'Invalid login or password.');
      }
      let id = idOf(identifier);
      if (validEmail(emailOf(identifier))) id = (await store.get(key('email', emailOf(identifier))))?.id;
      else if (validPhone(identifier)) {
        id =
          (await store.get(key('phone', identifier)))?.id ||
          (await store.get(key('phone', '+91' + identifier)))?.id;
      }
      const u = validId(id) ? await store.get(userPath(id)) : null;
      const ok = await checkPassword(password, u?.password || (await dummy));
      if (!u?.password || u.suspended || !ok) throw fail(401, 'Invalid login or password.');
      const token = random();
      await store.set(sessionPath(token), { id, version: u.version, expires: now() + 86400000 });
      res.cookie(cookieName, token, { ...cookieOptions, maxAge: 86400000 }).json(publicUser(u));
    })
  );

  app.get('/api/me', wrap(auth), (req, res) => res.json(publicUser(req.player)));
  app.post(
    '/api/logout',
    wrap(async (req, res) => {
      const token = cookie(req);
      if (/^[A-Za-z0-9_-]{43}$/.test(token)) await store.delete(sessionPath(token));
      res.clearCookie(cookieName, cookieOptions).json({ ok: true });
    })
  );

  const isLocalOrigin = localReset && !secure && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  const cashEnabled = process.env.CASH_WALLET_ENABLED === 'true' && typeof store.dueAviator === 'function';
  const rouletteMode = require('./roulette-mode').rouletteMode({localOrigin:isLocalOrigin,secure,cashEnabled});
  require('./lobby-rankings').installRankings({app,store,wrap,rate,cashEnabled});
  if (cashEnabled) {
    require('./access-pass').cashDepositRoutes({app,store,auth,wrap,rate});
    app.locals.attachCashAviator = cashAviator({app,store,auth,wrap,rate});
  }
  const { isAdmin, isSuperAdmin } = adminRoutes({
    app,
    store,
    wrap,
    auth,
    adminAuth,
    rate,
    adminEmails,
    verifyOwnerPassword: owner.verify,
    localReset: isLocalOrigin,
    cashEnabled,
    verifyPassword: checkPassword,
    passwordHash,
  });

  require('./support').supportRoutes({app,store,wrap,auth,rate,isAdmin});
  require('./rewards').rewardRoutes({app,store,wrap,auth,adminAuth,rate,isAdmin,isSuperAdmin,cashEnabled,local:isLocalOrigin});
  require('./access-pass').accessRoutes({ app, store, wrap, auth, rate, local: true });
  async function patangActionSession(req, res, next) {
    const {session} = await readSession(req);
    req.player = {id:session.id};
    req.patangSession = session;
    next();
  }
  require('./patang').install({app, store, wrap, auth, patangActionSession, rate, cashEnabled, local:isLocalOrigin});
  if(rouletteMode!=='disabled') {
    const roulette=require('./roulette-practice').install({app,store,wrap,auth,rate,mode:rouletteMode});
    app.locals.attachRouletteSocket=roulette.attachSocket;
  }
  require('./game-wallet').gameWalletRoutes({ app, store, wrap, auth, rate, enabled: isLocalOrigin });
  require('./banner-settings').bannerRoutes({ app, store, wrap, adminAuth, rate, isAdmin });
  require('./game-fees').feeRoutes({ app, store, wrap, auth, adminAuth, rate, isAdmin, isSuperAdmin, enabled: true });
  require('./matka-practice').matkaRoutes({
    app,
    store,
    wrap,
    auth,
    adminAuth,
    rate,
    isAdmin,
    localScoring: true,
    localAccess: localReset,
  });

  const boardLive = require('./board-live/routes').boardRoutes({
    app,
    store,
    wrap,
    auth,
    rate,
    local: isLocalOrigin,
  });
  app.locals.attachBoardLiveSocket = boardLive.attachSocket;

  require('./ludo-friends').friendRoutes({ app, store, wrap, auth, rate, local: isLocalOrigin });

  const ticTacToe = require('./tic-tac-toe').install({app,store,wrap,auth,adminAuth,rate,isSuperAdmin});
  app.locals.attachTicTacToeSocket = ticTacToe.attachSocket;

  // Cache only a routing hint (not authentication). Every action revalidates
  // the actual session document and player inside its atomic transaction.
  const chickenSessionHints = new Map();
  async function chickenActionAuth(req,res,next){
    const token=cookie(req);
    if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw fail(401,'Login required');
    const key=sessionPath(token);
    let hint=chickenSessionHints.get(key);
    if(!hint||hint.until<=now()){
      const {session}=await readSession(req);
      if(session.version===undefined)throw fail(401,'Session expired');
      hint={id:session.id,until:Math.min(session.expires,now()+300000)};
      if(chickenSessionHints.size>=2048)chickenSessionHints.delete(chickenSessionHints.keys().next().value);
      chickenSessionHints.set(key,hint);
    }
    req.player={id:hint.id};
    req.chickenSessionPath=key;
    next();
  }
  require('./chicken-road').install({app,store,wrap,auth,actionAuth:chickenActionAuth,rate,isAdmin,isSuperAdmin});
  app.use('/api', (req, res) => res.status(404).json({ message: 'Endpoint unavailable in practice mode.' }));
  app.use('/control-vault-2df604624a', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.static(dist));
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));

  app.use((err, req, res, next) => {
    if ((err.status >= 400 && err.status < 500) || err.status === 503) {
      return res.status(err.status).json({ message: err.message });
    }
    console.error('Request failed:', err.code || err.name);
    res.status(500).json({ message: 'Server error. Try again.' });
  });

  return app;
}

if (require.main === module) {
  (async () => {
    const origin = process.env.APP_ORIGIN;
    const local = process.env.LOCAL_PRACTICE === 'true';
    if (!origin) throw new Error('APP_ORIGIN is required.');
    if(process.env.HOSTED_PRACTICE_ROULETTE==='true' && !local && (process.env.LOCAL_PRACTICE!=='false'||process.env.CASH_WALLET_ENABLED!=='false'||process.env.NODE_ENV!=='production')) throw new Error('Hosted roulette requires production, LOCAL_PRACTICE=false and CASH_WALLET_ENABLED=false.');
    if (
      local &&
      (process.env.NODE_ENV === 'production' || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
    ) {
      throw new Error('Local practice must use a loopback origin outside production.');
    }
    if (!local && (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM)) {
      throw new Error('RESEND_API_KEY and MAIL_FROM are required.');
    }
    if (process.env.NODE_ENV === 'production' && !origin.startsWith('https://')) {
      throw new Error('Production requires HTTPS APP_ORIGIN.');
    }

    const store = local
      ? await require('./local-store').localStore(path.join(__dirname, '.local-practice', 'db.json'))
      : firestoreStore();

    const mail = local
      ? async ({ id, token, kind }) =>
          console.log(`LOCAL TEST ${kind}: ${origin}/reset#token=${encodeURIComponent(token)}&id=${encodeURIComponent(id)}`)
      : sendMail;

    const app = createApp({
      store,
      mail,
      origin,
      localReset: local,
      secure: origin.startsWith('https://'),
      superadminPassword: process.env.SUPERADMIN_PASSWORD || '',
    });

    const http = require('node:http');
    const { Server } = require('socket.io');
    const server = http.createServer(app);
    const io = new Server(server, {
      cors: { origin, credentials: true },
      allowRequest: (req, callback) =>
        callback(null, !req.headers.origin || req.headers.origin === origin),
    });

    app.locals.io = io;
    app.locals.attachRouletteSocket?.(io);
    app.locals.attachTicTacToeSocket?.(io);
    if (typeof app.locals.attachBoardLiveSocket === 'function') {
      app.locals.attachBoardLiveSocket(io);
    }
    app.locals.startPatang(io);
    (app.locals.attachCashAviator || attachAviatorSocket)(io);

    const port = Number(process.env.PORT) || 5001;
    server.listen(port, local ? '127.0.0.1' : '0.0.0.0', () =>
      console.log(`StarPlayers practice server ready on port ${port}`)
    );
  })().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}

module.exports = { createApp, validPhone };