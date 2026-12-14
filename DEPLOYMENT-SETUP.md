**V20 update:** Read `V20-RENDER-UPDATE.md` first for the existing Render service, hosted VOLT 37, and its separate virtual practice wallet. This file contains historical setup notes; do not recreate the live service or database.

Current signup, referral, game unlock and payment instructions are in ACCESS-SETUP.md. These supersede earlier welcome-claim and payment descriptions below.

# StarPlayers — deployment staging guide

This package preserves the latest local free virtual-coin project and adds branded account emails. It is not a production-ready synchronized multiplayer or cash gaming system. Do not enable local practice on a public server. No actual money payments, payout, or redemption are supported.

## 1. Local Mac test
Extract the ZIP and open the StarPlayers directory in VS Code. Stop previous servers. Run `cp backend/.env.example backend/.env`, edit the file to set `SUPERADMIN_PASSWORD` to a unique 12-digit secret, then `node start-local.cjs`. Open http://localhost:5173 and http://localhost:5173/control-vault-2df604624a. Local test activation and reset URLs appear in the backend terminal; they are not delivered by email. Never share those URLs. The backend health URL is http://localhost:5001/api/health.

## 2. GitHub
Create a private, empty GitHub repository. From the StarPlayers folder:

```sh
git init
git add .
git status --short
git commit -m "StarPlayers staging"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/starplayers.git
git push -u origin main
```

Check staged files before committing. Never commit .env, service-account keys, local player data, logs, or secret reset links. Keep downloaded Firebase keys outside the repository. A private repository is not a secret manager.

## 3. Firebase (separate staging project)
Open https://console.firebase.google.com/; create a project and Firestore database in production mode. Pick a suitable available region. This project uses the backend Admin SDK and its own account authentication, not client Firebase Authentication. Keep the included deny-all client rules. From the project root, install the CLI (Node required), choose the staging project and deploy:

```sh
npm install -g firebase-tools
firebase login
firebase use --add
firebase deploy --only firestore:rules,firestore:indexes
```

Project Settings > Service Accounts: generate a new private key for the backend (where permitted). Use a dedicated least-privilege service account if possible. Copy the JSON securely into the Render secret environment variable; do not send it to anyone. Firestore collections are created as the relevant endpoints are used. Set usage alerts and backups as appropriate.

## 4. Resend email
Create an account at https://resend.com/ and verify a sender domain you control. Add exactly the DNS records shown in the provider dashboard; verify the domain. Create a sending API key. Use a verified From address, e.g. `StarPlayers <accounts@your-domain.example>` (replace the placeholder). Disable email click tracking for these sensitive password links if enabled; URL fragments must remain intact. No password should be emailed. The app sends a one-time setup/reset link with a 30-minute validity and a user ID. The new HTML and plain-text templates are in `backend/account-email.js`; logo asset is `frontend/public/images/logo.png`. The logo URL becomes `/images/logo.png` on the configured public HTTPS origin. Some email clients block remote images; alternative text is included. Sender avatar/BIMI is separate and not configured.

## 5. Render staging
Go to https://dashboard.render.com/ and connect the private GitHub repo. Create a Blueprint using `render.yaml`, or a Node Web Service from the repo root (root directory blank). Build command:

```
npm ci --prefix frontend --include=dev && npm run build --prefix frontend && npm ci --prefix backend --omit=dev
```

Start command: `npm start --prefix backend`. Health check: `/api/health`. Use Render's assigned port; no manual PORT needed. Configure the following environment variables in Render:

| Name | Value |
|---|---|
| NODE_ENV | production |
| NODE_VERSION | 22.16.0 |
| LOCAL_PRACTICE | false |
| CASH_WALLET_ENABLED | false |
| HOSTED_PRACTICE_ROULETTE | true |
| APP_ORIGIN | actual HTTPS service origin, no path or trailing slash |
| FIREBASE_SERVICE_ACCOUNT_JSON | full service account JSON (secret) |
| RESEND_API_KEY | sending key (secret) |
| MAIL_FROM | verified From address |
| SUPERADMIN_PASSWORD | unique 12-digit secret |

Deploy, check logs and open `/api/health`. Use the exact deployed HTTPS origin in APP_ORIGIN, otherwise email links and origin checks will fail. For a custom domain, use Render's Custom Domains settings and the DNS records it provides, then update APP_ORIGIN and redeploy. Provider interfaces and pricing may change.

## 6. Test checklist before launch
- Health endpoint responds, `realMoney` is false.
- Test registration with an address you control; check inbox/spam; verify logo, button and link.
- Set a password of at least 12 characters, login and logout. Request a password reset; test that the previous session and used token are invalidated.
- Test staff access, unauthenticated API rejection, and separate owner login. Admin URL is not a substitute for authentication. Add MFA and have security reviewed before exposing to the public.
- Do not use real banking details or payment references.
- Hosted wallet, welcome activation, bulk bonus, local player coin management and per-mode fee settings are not migrated to hosted Firestore by this package. Do not turn on LOCAL_PRACTICE to bypass this. Restrict staging access.

## 7. Socket.IO (future implementation, not installed here)
Socket.IO does not require its own service account. In a development branch install `npm install --prefix backend socket.io` and `npm install --prefix frontend socket.io-client`. This only installs dependencies, not synchronization. A future server must attach Socket.IO to the Express HTTP server, authenticate session cookies at handshake and re-check authorization for commands, validate origin, and limit message rates. Use same-origin HTTPS connections. Keep gameplay state server authoritative, with per-room updates, versioned snapshots, reconnect recovery and no client-reported scores accepted as authoritative. For free play, synchronize Ludo and Snakes & Ladders within each match room, and shared practice round/status updates across viewers. Do not expose local wallet or test deposit endpoints. Add tests for disconnect, duplicate actions and 100 concurrent connections; only claim capacity after measurement. Redis is optional for future multi-instance coordination; it does not replace authoritative state. Do not advertise games as fully live yet.

## 8. APK later
After staging, security, hosted free-play and live synchronization are complete, consider Capacitor for Android. Website and APK can use the same backend. No APK is included here.

## Verification scope
Account email template unit tests and existing standalone tests can run after extraction; run `npm test --prefix backend` after installing dependencies. Live email delivery, Firebase, Render, full browser build and 100-user load test require an actual configured environment. No provider accounts or live services were created by this package.
