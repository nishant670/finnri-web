# finnri-web — notes for coding agents

## What Finnri is

An Indian money app. People log expenses and income by voice, text, a bill scan or a tap (cash, card or any UPI app), AI drafts the entry, and nothing is saved until they confirm. **Tagline: "Track money. Save money."** (Hindi "Hisaab rakho. Paisa bachao."). Tracking is the means; the point is to see money in and out, **find the leaks** and **save towards goals**. Splits are framed as "get your money back". No bank login, no loans, no ads.

This repo is the Next.js site at `finnri.app`: the public landing page and free tools (`/tools`, SIP and EMI), legal pages, the hosted Razorpay pay page (`/pay`), split invites, the signed-in web app (`/dashboard`: it does almost everything the phone app does, kept simple; a friend on an iPhone who got a split link is the main case) and the admin console (`/admin`). The full brief is `PRODUCT_BRIEF.md` in the shared `finnri/docs/` folder beside this repo (`../docs/` from the main checkout, `../../docs/` from a worktree in `finnri/.worktrees/`). That folder is deliberately not in git; its index is `README.md` there.

## Brand

The ₹-F mark (R1), charcoal on a coral tile; Mukta ExtraBold wordmark `finnri`, outlined (`finn₹i` with a coral ₹ only for big moments like the hero). Coral `#FF8865`, coral deep `#E8663F` (coral text on light), charcoal `#2D2D2D`, ink `#1A1A1A` (dark background), blush `#FDF5F7` (light background).

- Mark and wordmark paths: `app/lib/brand.ts`, drawn by `app/components/ui/BrandMark.tsx`. They are generated from `docs/brand/src` in the shared folder; edit there, not here.
- Colour tokens: `app/globals.css` (`--accent` and friends, light and dark). Use the variables, not hex.
- Fonts: Bricolage Grotesque (display) and Inter, self-hosted by `next/font`.

## The app's look (signed-in app, sign in, invites)

The signed-in app, `/login` and `/invite` wear the phone app's look, direction A "Warm layers": Plus Jakarta Sans and warm colours, light and dark. The public site, legal pages, `/pay` and `/admin` keep the brand look above.

- `app/components/ui/AppLook.tsx` wraps those routes in `.app-look`; the colours are the `.app-look` blocks at the foot of `app/globals.css`. Inside it the usual utilities (`bg-card`, `text-muted`, `font-display`…) already mean the app's colours and typeface, so an old page is restyled without edits. New roles: `bg-block`, `bg-art`, `border-edge`, `shadow-lift`, `shadow-lift-lg`.
- A shared piece that must look different inside the app uses the `app:` variant (`app:bg-toast`), so admin pages stay as they are.
- **One pop-up:** `app/components/ui/Sheet.tsx`. A bottom sheet on a phone, a right-hand panel on a desktop. New forms and pickers in the app go in it.
- **The frame:** `app/components/dashboard/DashboardLayout.tsx`. A phone has five places in a bottom bar (Insights, Money, Home, Splits, Profile); a desktop has a sidebar (Home, Transactions, Insights, Money, Splits, the person at the foot). Which page sits where is `app/lib/shell-nav.ts`. A screen that should fill the phone calls `useFocusedScreen`.
- On a phone every tap target is at least 44 px and every input is 16 px text (smaller text makes iOS zoom the page); `globals.css` enforces the second, `data-big` opts a large figure out.
- Money out shows no minus; money in shows a green plus.
- An iPhone's Home Screen app shares nothing with Safari, no cookies and no storage, so it opens signed out (only a Mac's "Add to Dock" copies Safari's cookies). What follows from that, such as a guest not being offered the icon, is in `app/lib/home-screen.ts`.
- To look at the app in the iOS Simulator's Safari, run `npm run dev`. The production build tells the browser to load everything over https, Safari applies that to `http://localhost` too, and `next start` shows a blank page there.
- Not on the web for now: its own microphone, alerts, an app lock, offline saves, bank SMS, the widget.

## Rules

- **PRs go to `testing/receipts-and-statements`**, never `main`. Production moves only through one `testing → main` PR (Vercel deploys `main` to `finnri.app`). Work in a worktree: `finnri/.worktrees/finnri-web-<topic>`.
- **Deploy the API first** when a page needs a new endpoint.
- The server reads the API bearer as **`API_AUTH_BEARER`** (the API itself calls it `AUTH_BEARER`); the wrong name fails silently.
- The session token lives in an httpOnly cookie, and the CSP uses nonces (`app/lib/csp.ts`). Don't move tokens into `localStorage` or add inline scripts without a nonce.
- Dialogs use `app/components/ui/Dialog.tsx` / `ConfirmDialog.tsx` (and `Sheet.tsx` inside the app), never `window.confirm` or `alert`.
- Money goes through `app/lib/format.ts` (`formatMoney`, Indian grouping). The web must show the same numbers and words as the phone.
- **Pricing rule:** only AI reads cost credits; everything else is free. **Claims:** never "Finnri saves you ₹X"; say "Based on what you logged". Marketing copy follows the messaging table in `marketing/POSITIONING_AND_GROWTH_PLAN_2026-11-30.md` in the shared folder.
- `NEXT_PUBLIC_*` variables are baked in at build time: changing one on Vercel needs a redeploy.
- Before a PR: `npm run lint`, `npx tsc --noEmit`, `npm test` and `npm run build` pass, then `npm run test:e2e` (the build in a real browser against `e2e/mock-api.mjs`; nothing real is touched).
- Never start an app build; that only happens in `finnri-app` on the user's word.

## Where the plans live

In the shared `finnri/docs/` folder: `PRODUCT_BRIEF.md`, `DEV_TASKS_CHECKLIST.md` (pre-flight gate and the saving features B1–B7), `PRODUCTION_ENV.md` (Vercel variables), the positioning plan (landing H1, free leak and savings calculators for `/tools`), and `brand/README.md`. A doc that seems missing has usually moved to `completed/` or `archive/` there under the same name.
