Current signup, referral, game unlock and payment instructions are in ACCESS-SETUP.md. These supersede earlier welcome-claim and payment descriptions below.

CURRENT ADMIN UPDATE: Read ADMIN-ACCESS.txt first. New portal /control-vault-2df604624a; all old /admin page links and previous staff login instructions below are superseded. API routes are unchanged.

CURRENT UPDATE: Read SHARED-GAME-WALLET.txt first. Localhost now uses one free game wallet across the lobby and all four games; older descriptions of separate Matka balances or grant-funded local games are superseded. Hosted mode is unchanged.

UPDATE: Read MATKA-LOCAL-SIMULATION.txt first for the new local-only Matka coin rules and limitations. Older descriptions of one-point scoring apply to hosted/legacy rounds.

# StarPlayers — responsive lobby and test request approval edition

## Scope
Only free, non-redeemable test credits are supported. Sample UPI alias, scanner illustration and method selector are inert UI only. No bank/UPI/card integration, withdrawals, real money or conversion to real money. The four game entries remain. Matka is now a free server-recorded sample prediction exercise; Ludo, Aviator and Saanp-Seedhi assets and designs are retained. The player account and admin interface are responsive layouts; device-level testing is still required. Legacy practice game coins remain browser-local, not a server-authoritative financial wallet. Online friends Ludo and Matka sample prediction states are server-recorded separately. A browser can modify its own credits; never use this code for cash settlement. The server stores cumulative test grants and referral events, not game winnings or spend. Each browser applies grants locally once; credits are not shared balances across devices. Existing legacy browser credits are reset on first visit to this version; existing Firebase account identities remain valid.

## Referral rules (defaults)
- New accounts start at zero test credits and must receive admin approval for at least 300 free test credits in one request to unlock games. The referrer must also complete their own test top-up before playing. Below-minimum requests are rejected.
- Each verified user has a referral link `/?ref=1234567` (new accounts; existing long IDs remain valid) and an optional referral code on signup. A referrer must be a verified, non-suspended account. Signup binds the referrer permanently. Email and phone uniqueness remain enforced; phone ownership is not SMS-verified.
- First approved qualifying test top-up of an invited account awards 150 test credits to each party. For example, B adds 300, receives 450 total; A receives 150 extra. Direct signup receives only 300. Later top-ups never repeat the welcome/referrer grant. No retrospective awards if the campaign was paused or the referrer was suspended at qualification.
- Transaction reads and writes are atomic in Firestore; Unique synthetic TEST references prevent duplicate requests and repeated approval; rejection grants zero credits. Audit/credit history is server-recorded. No purchases, withdrawals or transfer features.
- The Super Admin may change the minimum and reward, pause the campaign, and pause games. Changes apply prospectively. Prior activated accounts stay activated. Pause is a UI access check, not secure game execution; an open game receives the new status on polling (about 15 seconds under normal connectivity).

## Quick laptop start (Node.js 22+)
From the extracted `StarPlayers` folder, run:
```
node start-local.cjs
```
First copy `backend/.env.example` to `backend/.env` and set `SUPERADMIN_PASSWORD` to your own 12-digit numeric password. This checks ports, installs dependencies if missing (internet required on first run), starts both servers, and prints the URLs. Use `http://localhost:5173` and `http://localhost:5173/control-vault-2df604624a`. Backend health: `http://127.0.0.1:5001/api/health`. Open `/admin` and enter that password; no player registration required. Ctrl+C stops both processes. No Firebase or mail credentials are required. Local data persists in `backend/.local-practice/db.json`. Use localhost, not a public address.

## Matka sample result test
1. Log in to the admin account, open `/admin`, select `matka`, choose Kalyan or Main Mumbai, and create a sample round.
2. Register a different player in a private browser window, activate via the terminal and submit a free test-credit request and have another admin approve it to unlock the game. Open Matka and submit one free prediction, e.g. Open ank `1`.
3. In admin, lock predictions. Enter sample open panna `128` and close panna `340`. Preview shows `128 – 17 – 340`. Publish once. The player's correct prediction earns one separate non-redeemable score point, visible in Matka. Incorrect guesses earn zero. No practice wallet debit or payout occurs.
4. Repeat publish with identical input: no second award. Published results cannot be edited. The two markets have independent rounds. Each round allows up to 100 accounts and one prediction per account. Recent player history covers the latest 30 rounds globally; scores persist across devices.
5. These are sample results, not live market results. No automatic live result source, schedule, stakes, odds, deposits or cash settlement. Admin actions are audited.

## Local laptop test (no Firebase or mail account necessary)
Install Node.js 22. In Terminal, go into the extracted `StarPlayers` directory. Use two terminals:

Terminal 1:
```
cd backend
npm install
cp .env.example .env
```
Edit `backend/.env` to have:
```
PORT=5001
APP_ORIGIN=http://localhost:5173
LOCAL_PRACTICE=true
SUPERADMIN_PASSWORD=
```
Then `npm start`. Local mode binds to 127.0.0.1 and writes a test database under `backend/.local-practice/`. The password setup and reset links appear in this terminal instead of sending actual mail. Copy them into the browser. Local mode is prohibited in production. Do not expose this mode to the internet.

Terminal 2 (from StarPlayers root):
```
cd frontend
npm ci
npm run dev -- --host localhost --port 5173 --strictPort
```
Open `http://localhost:5173` for players and `http://localhost:5173/control-vault-2df604624a` for admin. Local practice also accepts the equivalent `http://127.0.0.1:5173` frontend origin; other origins remain rejected. Use distinct emails and exactly 10 ASCII mobile digits for each new player account (no country code). The separate `/admin` portal uses the 12-digit password in backend `.env`. No default password or gaming account is required. Admin sessions expire after 8 hours or server restart. Keep this password private; add MFA before any public deployment. Existing delegated admins use their authorized player login.

### Manual smoke test — updated approval flow
1. Sign into the separate Super Admin portal and register and activate two separate player accounts (use separate browser profiles). Open Refer for A and copy referral link; register B with this link.
2. As B, select Wallet, enter 300 test credits, select Google Pay (test) or PhonePe (test), generate a synthetic TEST reference and submit. Do not send money or use a real UTR. Balance remains unchanged while pending.
3. As Super Admin, open /admin > deposits, refresh, approve B. B has 450 cumulative grants and unlocks games; A receives 150 referral credits, but stays locked until their own qualifying approved request. Polling refreshes within approximately 15 seconds.
4. Try duplicate approval (no repeat credit), another approved request (no repeated referral reward), and reject another request with a reason (no grant). Direct account receives 300 only on approval.
5. In players, search name, email, phone or ID, add manual test credits with reason, or assign/revoke delegated admin. The delegated admin must sign in again after a role change. The environment-configured Super Admin is not a player account and cannot be demoted through the UI.
6. In payment, change the non-payable sample alias (must end in @test.invalid), choose gold/blue/mono illustration, or pause test requests. No real QR upload, UPI app launch, money collection, cash payout or bank validation is included. In settings, manage minimum, referral reward and game availability.
7. Test on narrow and wide browser sizes; verify actual game layouts separately. Do not start a second backend if port 5001 is already in use. Stop old local servers using Ctrl+C in their original terminals; do not kill unrelated processes.

## Render + Firebase
1. Create Firebase project, enable Firestore, publish `firestore.rules` (denies direct client access), and deploy `firestore.indexes.json` using Firebase CLI (`firebase deploy --only firestore:rules,firestore:indexes`) or create the listed composite indexes in console. Server SDK uses private service-account credentials.
2. Create Resend account and verify sending domain. Configure its API key and verified sender. Gmail is a recipient; sender does not have to be Gmail.
3. Push this project to a private Git repository. Create Render Blueprint from `render.yaml`. Build command: `npm ci --prefix frontend --include=dev && npm run build --prefix frontend && npm install --prefix backend --omit=dev`; start: `npm start --prefix backend`; health: `/api/health`.
4. Set Render environment variables `FIREBASE_SERVICE_ACCOUNT_JSON` (entire JSON), `RESEND_API_KEY`, `MAIL_FROM`, `APP_ORIGIN` (exact HTTPS site URL, no trailing slash), `SUPERADMIN_PASSWORD` (12 digits; private). Never set `LOCAL_PRACTICE=true` in production. Do not place credentials in frontend or repository. Visit `/admin` to sign in with the configured password. Add MFA and review authentication before making the portal public.
5. Test actual Firestore transactions, indexes, email delivery, browser/mobile UI and deployment before external access. Generate and commit backend lockfile after successful install and use `npm ci` thereafter.

## Socket.IO live games
The Socket.IO server shares the same Render web service and HTTPS origin as the REST API. It authenticates the existing HttpOnly player session cookie. Local Vite development proxies `/socket.io` to the backend.

- Ludo and Saanp-Seedhi send room commands over Socket.IO. The server checks room membership, turn, game rules and revision, then streams the authoritative room state to each connected player.
- Aviator broadcasts one server-generated practice round timeline to connected players. Each player's practice bet panels and balance remain local and are not a shared bet table or a server-settled wallet. The bet history shows only that player's entries.
- Matka sends Socket.IO notifications when a practice round or prediction changes. The client then reloads its authorized status from the API.
- Room and current Aviator round state are held in the running Node process. A Render restart or spin-down clears waiting rooms and starts a new Aviator round. This setup uses one web-service instance. Multi-instance scaling requires shared room storage and a Socket.IO Redis adapter.

This is realtime free-practice gameplay. It does not provide cash wagering, payouts, or a financially authoritative wallet.

## Admin dashboard
Super Admin: separate password from `SUPERADMIN_PASSWORD`, can assign delegated admin roles, set payment simulation appearance, grant virtual credits, configure games/referrals, review requests, and manage users. Delegated Admin: can review pending test requests (not their own), suspend/restore ordinary accounts, view logs and manage Matka sample rounds. Role changes invalidate existing sessions. Latest 200 accounts, 200 requests, 200 credit events and 100 audit records; search/metrics cover loaded accounts, not the whole database. The server tracks grants, not actual live game balances. The original four games and their internal screens are retained; only lobby, account/referral and admin layouts were redesigned. Hero/game/invite artwork is cropped from the requested reference mockup; no standalone vector assets were available. Lobby has two columns on narrow displays and four on wide ones. No actual device test was possible in the build environment.

## Tests and limitations
- `node --test backend/test/practice-admin.test.js` passed: mocked route dispatch using actual persistent local store, threshold, pending approval/rejection, both rewards, direct account, replay, role access, sample payment settings, manual credits, suspension, persistence. This is not HTTP or Firebase integration testing.
- `node --test frontend/src/games/aviator/tests/engine.test.mjs`: all 12 existing tests passed.
- Backend JS syntax and JSX parser checks passed. Full HTTP auth test (`npm test --prefix backend`), Vite build, browser/device checks and live cloud integrations were not executed successfully because dependencies and credentials were unavailable in the offline environment. Install packages and test on the laptop before deployment.
- Prior game implementations use client-local state and are unsuitable for real-money operation. Real money launch requires a separate reviewed server-authoritative game and financial architecture, verified payment provider, security testing and jurisdiction-specific legal/regulatory approval. No cash mode or production activation switch exists here. License scope was not independently verified.

## Online Friends Ludo (free multiplayer)

- Open Ludo, select 2, 3 or 4 players, choose **Online Friends**, then **Create / Join Room**. The host shares the 12-character room code or invite link. Other players sign into their own accounts, unlock Ludo using approved free test credits, then select Online Friends and enter the code. If a shared link opens the login screen, sign in first and reopen the link or enter the code manually. The game starts automatically when the room fills.
- Friends matches cost zero credits, with no winnings, wallet changes, monetary value, or cash-out. Local Friends and Bots modes remain available. Dice and legal moves are enforced by the server with the existing Ludo rules; room writes use database transactions and revision checks to reject stale or duplicate actions. Polling synchronizes devices approximately every two seconds under normal network conditions.
- If a browser disconnects or reloads, re-enter the same code with the same account. Rooms persist for 24 hours from the last successful mutation; explicit leaving cancels a running match. The host can restart a completed match. There is no automatic turn timeout or replacement bot. Expired room documents are rejected by the server; optionally configure Firestore TTL on a separate timestamp field in a future release to automate storage cleanup.
- The existing admin Ludo ON/OFF switch and account suspension also apply to private rooms. No new environment variables, server ports, Firestore indexes or WebSocket service are needed. For separate phones use the same HTTPS Render deployment; local mode is loopback-only. For local testing use separate browser profiles/incognito sessions on the same computer. The existing Render deployment process is unchanged.
- Tested via `node --test backend/test/ludo-friends.test.js backend/test/practice-admin.test.js` with mocked HTTP routing and persistent local store. Full frontend build, actual HTTP/Firebase integration and two-phone gameplay need verification in the deployment environment.

## Matka update verification
Five dependency-free backend tests (Matka, Ludo rooms and referral/admin) and 12 Aviator engine tests passed. Frontend JSX syntax checked with TypeScript parser; full npm build, HTTP browser smoke test and Firebase deployment not verified in the offline environment.

### Super Admin local test reset
In localhost mode, Super Admin can open `test reset`, enter their current password and type `RESET TEST GAMES`. This deletes free Ludo rooms and cancels unfinished Matka sample rounds (cancelled entries retained), allowing fresh rooms/rounds. It never deletes users, balances, referrals, deposits, UTR references, published results, or audit logs. The backend enforces role and local-only storage restrictions; regular admins and hosted/Firebase mode cannot use it. Browser-local game balances and caches are not reset.

### Bank withdrawal UI preview
Open Wallet > Withdrawal (demo). Fill sample details populates a fictional holder, account number, confirmation and IFSC. Preview Withdrawal validates matching numbers, the fixed fictional fixture and whole sample amount. It displays a masked preview in memory only; nothing is submitted, stored, sent to the admin, deducted or paid. Do not enter real bank details. All existing practice and admin features are unchanged. No real withdrawal API or payment integration is included.

## Consolidated final local test edition
Start with `START-HERE.txt`. The wallet now includes amount shortcuts and a refined dark/gold form layout. The admin deposits view can search loaded requests by synthetic UTR reference, player ID and player name. Super Admin can configure a fictional account-holder display name alongside the existing non-payable test alias and scanner illustration. The name is saved with new test requests. Legacy records use the default display name. No payment transfer, QR upload, external payment app launch, or real bank withdrawal is enabled. Withdrawal remains a local form review for fixed fictional account details. Socket.IO and APK are not included. See START-HERE.txt for current verification limits.

## UI and navigation update
See START-HERE.txt for page addresses and local limits. New user IDs are random seven-digit strings with collision detection. Legacy IDs remain accepted. Local password minimum is six characters; hosted minimum is twelve. The scanner and methods remain simulations. No cash settlement, real UPI integration, or per-game commission. The old Matka selection grid inspired the new layout; its old client-side wallet logic was not copied.

### Virtual selection coins
For free Matka predictions, select 10, 20, 50, 100 coins or enter a custom whole-number value from 1 to 10,000 before selecting each number. Tap an unsubmitted selection again to update its value; remove via the selection chip. The per-number value is stored as selectionCoins and shown in history. Selection coins are annotations only: no balance deduction, cash value, or effect on the one-point correct-answer score. Existing predictions and legacy confidence fields remain valid and are not converted into coin values.

### Local bulk bonus
Super Admin > Bulk bonus (`/admin/bulk-bonus`) grants non-redeemable shared free game coins to verified active non-staff players. Enter amount, reason, and SEND BONUS confirmation. The transaction checks recipient count, records campaign and individual entries, and rejects duplicate request ID reuse with changed inputs. Not connected to test deposits, withdrawals or hosted mode. Preserve backend local database and .env when upgrading.
