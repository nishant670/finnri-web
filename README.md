# Finnri web

**Track money. Save money.** Finnri is an Indian money app: log what you spend and earn by voice, text, a bill scan or a tap, see where your salary leaks, get back what friends owe you, and save towards your goals. No bank login, no loans, no ads.

This repo is the Next.js site at [finnri.app](https://finnri.app): the landing page, free SIP and EMI tools, legal pages, the hosted Razorpay pay page, split invites, the signed-in dashboard and the admin console. The Android app is `finnri-app` and the API is `finnri-api`. Rules for agents and contributors are in [CLAUDE.md](CLAUDE.md).

## Local setup

```bash
cp .env.example .env.local
npm install
npm run dev
```

The frontend reads `NEXT_PUBLIC_API_URL` and defaults to
`http://localhost:8080`. Start the Go API from `../finnri-api` and allow the
web origin through the backend CORS configuration.

## Current API coverage

- Authentication: Google sign-in and guest sessions (OTP is built in the API but switched off). The session lives in an httpOnly cookie.
- Overview and reports: `GET /v1/dashboard` with date ranges and timezone (Insights merged into Overview and Reports in the Nov 2026 redesign).
- Transactions: list/search/filter/paginate, create, edit, parse, duplicate, delete,
  account linking, and CSV export of the current result page.
- Accounts: list, create, update, set default, and guarded delete.
- Splits: friends, groups, shared bills, inline transaction splits, balances,
  settlements, and activity history.
- Notifications: list, unread count, mark one/all read.
- Planning: budgets, recurring-payment schedules, and mark-paid actions.
- Tools: backend-powered EMI calculation and amortization schedule.
- Profile and billing: username, passes and payment history, the hosted pay page (`/pay`).
- Admin (`/admin`): users (real users vs Play robots), audience, trials, gifts, feedback, AI usage, card catalogue, ops.

Bank sync, bulk editing, open-ended AI advice, and generated financial
forecasts are intentionally not claimed by the web product. Never claim that
Finnri saves anyone a specific amount until it has been measured.

## Quality checks

```bash
npm run lint
npx tsc --noEmit
npm test
npm run build
```

A browser smoke test drives that build through the landing page, guest sign-in, the dashboard and sign-out, with a fake API behind the proxy (`e2e/`). It needs the build above and, once, `npx playwright install chromium`:

```bash
npm run test:e2e
```

## Deploys

`main` deploys to `finnri.app` on Vercel. PRs go to `testing/receipts-and-statements` (staging) only; production moves through one `testing → main` PR. Production variables are listed in `PRODUCTION_ENV.md` in the shared `finnri/docs/` folder.
