# AZAR Aviator — animated React FUN MODE

Complete self-contained React front-end component in `frontend/src/games/aviator/`.

**This is a browser-only practice/demo game, with virtual credits and no real-money bets, wallet integration, payouts, multiplayer, or provably-fair claim.** The red plane, logo, radial backdrop, burst and original 10 WAV audio files are bundled locally. No image/sound CDN is needed.

## Integration into an existing React site

Place the **entire `aviator` folder** in your project's `frontend/src/games/` directory. In your existing React Router file:

```jsx
import AviatorGame from './games/aviator/AviatorGame.jsx';
// Inside <Routes>:
<Route path="/aviator" element={<AviatorGame onExit={() => navigate('/')} />} />
```

If your routes are declared in another folder, adjust the import relative to that folder. Alternatively import the default export from `'./games/aviator'` and render `<AviatorGame />` directly.

**Props:**
- `initialDemoCredits={4950}` — simulated starting balance, not INR.
- `onExit={() => navigate('/')}` — optional exit callback.

It is intentionally independent of your existing `server.js`, Axios, JWT, or wallet endpoints. All assets import via Vite/webpack bundlers and have local paths. Place your own `onExit` callback when embedded.

## Run standalone demo (Mac/Windows/Linux)

```bash
cd frontend/src/games/aviator/_demo
npm install
npm run dev
```

Open the Vite local URL shown in your terminal. To build: `npm run build` from `_demo/`.

**Sound:** click or interact once to unlock audio on mobile Safari/Chrome. Use the speaker button to mute/unmute, the menu to toggle background music. Browsers block unsolicited autoplay.

**Demo mechanics:** Two independent bet panels, cancel a queued demo bet, manual cashout, auto cashout, optional repeat next-round demo bets, local round history, sample bot rows explicitly tagged "demo", menu, help dialog, keyboard-accessible controls. Bets are virtual and random outcomes use browser-side sampling. Reloading resets the demo balance; nothing is stored in a financial backend.

**Implementation notes:** React reducer avoids double cashout and state races. The growing curve is `e^(0.23 * elapsedSeconds)` capped by the demo round crash target. All modules and scoped CSS stay inside this one game folder. No external sound or image references.

**DO NOT treat this as a payment-ready casino product.** Real-money processing, licensing/legal compliance, authorization, server-side accounting, audited RNG, bet locking, antifraud, rate limits, and reconciliation are not implemented.

## Browser verification

The gameplay state machine has 12 Node.js tests in `tests/engine.test.mjs`. Run `node --test tests/engine.test.mjs`. Layout was statically rendered at 320, 375, 390, 430, 768, 1024, and 1440 CSS pixels without horizontal overflow. The full Vite demo needs `npm install` on a machine with package registry access.
