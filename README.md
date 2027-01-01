# Overgeared Hero — 3-Pet Feed Optimizer

Zero-dependency static web app for finding the optimal (and zero-respec) feed split across 3 identical top-tier pets in **Overgeared Hero** (verified Lv. 1–56, with Lv. 57–80 extrapolation).

## Project Layout

```text
public/
  index.html         Semantic markup & UI
  styles.css         Dark theme styles
  _headers           Security & cache headers for Cloudflare Static Assets
  LICENSE.txt        Deployed MIT license + Fan Kit carve-out notice
  assets/            Unaltered Fan Kit pixel UI icons (4 PNGs)
  js/
    data.js          Verified Lv. 1–56 curve + Lv. 57–80 extrapolation (RAW, LEVELS, VERIFIED_MAX_BUDGET, MAX_BUDGET)
    solver.js        Pure solver, Pareto breakpoints, Hull/5x+2/Even/Two/Single paths & metrics
    chart.js         HiDPI <canvas> chart (6 Y-axis modes, Log X, zoom, minimap) & head-to-head analytics
    main.js          DOM wiring, localStorage persistence, table/chart sync
scripts/
  dev.js             Lightweight Bun.serve static dev server for ./public
tests/
  solver.test.js     Brute-force equivalence, breakpoints, strategies, synthetic curve
  chart.test.js      Tick helpers & mock 2D canvas draw checks (no NaN/Infinity)
  app.test.js        HTML ID parity, editorial checks, pet inputs, localStorage, lazy table
wrangler.jsonc       Cloudflare Workers Static Assets config -> ./public
```

## Commands

```powershell
bun run dev          # Serve ./public locally on http://127.0.0.1:3000
bun test             # Run bun:test unit, chart, and integration suites
bun run cf:dev       # Preview via Cloudflare Wrangler locally
bun run cf:dry-run   # Validate Workers Static Assets bundle without deploying
bun run cf:deploy    # Deploy ./public to Cloudflare Workers
bun run cf:whoami    # Check Cloudflare CLI auth status
```

## Deployment (Cloudflare Workers)

Configured in `wrangler.jsonc` as a pure static-assets Worker (no `main` backend script):

- **Production:** `https://ogh.supermikal.no` (`custom_domain: true`).
- **Branch previews:** `workers_dev: false` disables the duplicate production `workers.dev` mirror, while `preview_urls: true` enables `<branch>-ogh-things.<subdomain>.workers.dev` preview URLs.
- **Recommended Workers Builds (GitHub) settings:**
  - Build command: `bun test`
  - Deploy command (`main`): `npx wrangler deploy`
  - Non-production branch deploy command: `npx wrangler versions upload`

## Game Mechanics & Extending Data

- Resetting a pet to Lv. 1 refunds 100% of feed for free, so optimization is over `total = unspent + cumCost(pet1) + cumCost(pet2) + cumCost(pet3)`.
- Exact 5:1 stat ratio: `HP = 5 * ATK` at every level. The in-game UI truncates HP to one decimal place starting at Lv. 37 (e.g., `10,350` displays as `10.3K`). Always derive HP as `ATK * 5`.
- ATK/lv is constant in 5-level blocks and jumps at every `5x + 1` level. Upgrade cost increases linearly in 10-level blocks after Lv. 10.
- Compared strategies include **Optimal**, **No-respec (Hull)**, **No-respec (5x+2)**, **Even split**, **Two maxed** (Pets 1 & 2 even, leftover on Pet 3), and **Single maxed** (max Pet 1, then Pet 2, then Pet 3).
- **Verified vs. Extrapolated data:** `RAW` in `public/js/data.js` contains only verified Lv. 1–56 captures. `extrapolateRaw()` extends Lv. 57–80 dynamically (exact quadratic 10-level cost slope; power-law efficiency decay on 10-level ATK jumps anchored at Lv. 56). Values using Lv. 57–80 are tagged `est.` in tables/tooltips, trigger a warning banner, and render as **dotted lines** on the plot.
- To add verified levels (Lv. 57+), append `[atk, costToNextLevel]` pairs to `RAW` in `public/js/data.js`. Do **not** append extrapolated/unverified rows to `RAW`.
- `localStorage` persists unspent feed (`ogh_pet_feed`) and pet levels (`ogh_pet_levels`).

## Fan Kit Assets & Attribution

Selected unaltered pixel UI icons in `public/assets/` come from the official [Overgeared Hero Fan Kit](https://overgearedhero.com/en/notice/fan-kit-release-notice/). Keep this project non-commercial and ad-free, do not use official 5minlab / Overgeared Hero logos, and preserve the copyright notice in `public/index.html`.

© 5minlab Corp. All rights reserved.

## License

Source code is licensed under the [MIT License](LICENSE) (`Copyright (c) 2026 Mikal H Henriksen`, made by **Super Mikal**).

Icon files in `public/assets/` are excluded from the MIT License and remain subject to 5minlab's Fan Kit Terms of Use (`© 5minlab Corp. All rights reserved.`).

## Why `wrangler.jsonc` Instead of `cf` CLI 1.0 (`cloudflare.config.ts`)

Both **Bun 1.4.4** and **Bun 1.5.0** report `typeof require('node:module').registerHooks === 'undefined'`. Cloudflare's `cf` CLI 1.0 relies on `node:module.registerHooks` to load `cloudflare.config.ts` (tracked in [oven-sh/bun#50349](https://github.com/oven-sh/bun/issues/50349)). Using `wrangler` with `wrangler.jsonc` deploys the exact same Workers Static Assets cleanly today and can be migrated with `cf migrate` once Bun implements `registerHooks` or when running under Node.js 22.18+.
