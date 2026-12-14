# Deposits, game access and referrals

Both direct and invited signups start with zero coins and locked games. Share the signup URL with the ref query parameter. The signup form fills the inviter's ID and the server validates it. A verified INR deposit of ₹200 or more unlocks the account once. The full amount is credited at one playable coin per rupee. Spending the balance never re-locks the account. Admin-paused games remain paused.

On the first qualifying deposit with an eligible referral, add 150 play-only coins each to the invitee and inviter. Later deposits add only their deposit value. Earning an invite reward does not unlock the inviter's account. The receipt records the deposit and promotional amount separately. All game coins in this edition are non-redeemable. Sample withdrawal requests never access the playable balance. Existing unlocked accounts retain access.

## Checkout
Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET on the backend. Use test credentials on localhost. Follow START-HERE.txt for the local runner. For a live merchant deployment the payment provider must enable the merchant for this business and production credentials must be configured. Keep the secret off the frontend. No real transaction was performed during development.

Use the lobby to fund a locked account. Use Wallet for subsequent deposits. A pending checkout is reused with its original amount. On completion the backend fetches the order from Razorpay and validates the account, amount, currency and full paid state. If the browser closed, sign back in and choose Check payment status. Every verified order is recorded once in gameDeposits. The wallet credit, access change and both referral credits are committed in one transaction. The synthetic test-deposit review screen is separate and cannot unlock new accounts.

## Verification
Backend and frontend tests cover first deposits, amount mismatch, incomplete payment, repeated confirmation, concurrent verification, repeat deposits, signup locks and one-time referral rewards. Live Razorpay, Firestore, Render and end-to-end browser checkout require configured provider accounts. Some offline game outcomes still originate on the client. The play wallet must not be used as a cash payout ledger.
