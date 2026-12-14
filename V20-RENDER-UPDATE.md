# StarPlayers V20 — hosted practice staging update

Based on Starplayers-Clean-Source.zip. This is a replacement source tree, not a patch to merge over old assets. No production accounts, remote database or Render service were changed. Use an existing service only if it is intended for non-redeemable practice. Keep cash functionality disabled. Test a staging deployment first.

## Existing Render service
1. Back up the existing deployed commit, Render configuration and Firebase data. Keep the old local folder as a separate backup. Do not copy local db.json or .env into the repository. Do not create a new Firebase project or reset an existing one just for this update.
2. Replace the repository's tracked source with this clean tree in a new branch, including removal of obsolete images. Keep the existing .git directory locally; do not replace it. Review `git status` and `git diff --stat` before committing. If credentials were ever committed, rotate them; .gitignore does not remove tracked secrets/history. Never share credentials.
3. On the existing Render Node Web Service, use the repository root (blank Root Directory). No separate static frontend service is needed: Express serves frontend/dist and the API/Socket.IO from the same HTTPS origin. Do not create another Blueprint blindly; the included render.yaml is a staging reference.

Build command:
```
npm ci --prefix frontend --include=dev && npm run build --prefix frontend && npm ci --prefix backend --omit=dev
```
Start command:
```
npm start --prefix backend
```
Health check: `/api/health`

Environment variables (set in Render Dashboard, not source):
```
NODE_VERSION=22.16.0
NODE_ENV=production
LOCAL_PRACTICE=false
CASH_WALLET_ENABLED=false
HOSTED_PRACTICE_ROULETTE=true
```
Keep the existing valid `APP_ORIGIN` (exact HTTPS origin, no trailing slash/path), `FIREBASE_SERVICE_ACCOUNT_JSON`, `RESEND_API_KEY`, `MAIL_FROM` and `SUPERADMIN_PASSWORD` (12 digits). Do not expose their values or change the Firebase project ID by accident. Do not set a custom PORT; Render supplies it. If the existing service is not a practice-only service, deploy this branch to a separate staging service instead. The hosted roulette flag deliberately refuses cash mode.

## Firebase and wallet
The production path continues to use the original Firebase Admin SDK / Firestore adapter. Existing Firestore data and indexes are not migrated. Client Firestore rules remain deny-all; Admin SDK access depends on its service account/IAM. Review the actual project rules and service account permissions before launch; do not blindly deploy rules to a shared live project. The new collections are `rouletteHostedPracticeWallets` and `rouletteHostedPracticePlayers`. The server-only round seed stays in `roulettePracticePrivate/seed`. No new composite index is needed for direct roulette document reads/writes.

For eligible signed-in, unlocked accounts, hosted VOLT 37 grants 1,000 virtual points once per account. These are isolated from legacy practice balances and cash wallets; no purchase, transfer, redemption or cash payout from this wallet. Existing local shared-wallet behavior is retained in loopback development. Hosted balance and selections are updated transactionally; duplicate request IDs do not charge/refund twice, chip denominations and round windows are server-validated, and results/settlement are server-controlled. A completed round is settled when the game next requests state or a valid action. Zero balance does not auto-refill. Other legacy practice games retain their existing access and wallet paths, some of which still trust client-reported practice deltas; they have not been converted to fully authoritative hosted engines. No change to real-money features or payout logic.

## Smoke test (before updating live)
- Build logs complete successfully. Check `https://YOUR-SERVICE/api/health`: `ok:true`, `realMoney:false`, `roulettePractice:true`, `rouletteWallet:"isolated"`.
- Sign in with an existing authorized test account. Open VOLT 37. Confirm it displays 1,000 pts on first visit, and does not reset after refresh/restart. Do not use real payments.
- Add, erase, undo, clear; confirm points, result, history, phase synchronization, reconnect and pause control. Confirm homepage legacy balance is unchanged by VOLT 37.
- Check all eight existing game cards, Ludo art and game flows, registration/reset email and admin authorization. Check Chrome, Safari, iOS and Android audio after user taps. Test `roulette-audio-v14/test.html` on staging if audio fails. The background file is correctly named ambient.mp3 and uses HTML media playback.
- Compare network transfer and loading times with DevTools; no measured browser speed guarantee. Run load tests before opening public access. Monitor Firestore usage and server logs. Roll back by deploying the previous known-good commit if a smoke check fails; do not delete Firebase collections.

## Testing and assets
32 selected automated checks passed, including isolated wallet, route-mode gating and real Express API smoke tests against a temporary local store (not Firebase), corrected current Aviator/Ludo timing tests, and frontend wallet isolation. 118 JS/JSX/MJS/CJS files parsed; relative imports and converted asset paths verified. The frontend production build was attempted but unavailable Linux native Rollup/esbuild dependencies could not be downloaded (npm registry DNS failure); run the full build in Render. Actual hosted Firebase, Safari playback, deployment and all-game browser tests are unverified. Existing other games' logic was not rewritten.

17 Ludo images and eight homepage posters converted to lossless WebP at original dimensions, with identical decoded pixels checked against their source images. Existing four WebP tokens retained. Removed StarPlayers-bg1.jpg, StarPlayerd-bg2.jpg and starplayers.png; replaced used backgrounds with CSS gradients and old login/admin logo with a text wordmark. The distinct logo.png email asset and PWA icons remain because they are referenced. Initial homepage Ludo image preloads moved to game entry. The audio MP3 payload is unchanged, only extension and loader fixed.

## Local testing
The delivered ZIP contains no .env, local practice db.json, node_modules or dist. Use `cp backend/.env.example backend/.env` and set the private local admin password if needed. To retain local-only data, back up and copy the old `.local-practice` directory only to your own local project outside Git; never upload it. `node start-local.cjs` forces loopback practice, cash off, hosted flag off. The new ZIP begins without local user data unless you restore it locally.

Tests after dependency installation:
```
node --test frontend/test/*.mjs frontend/src/games/aviator/tests/engine.test.mjs backend/test/*.cjs
```
