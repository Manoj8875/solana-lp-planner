# LP Lens — Solana LP Position Planner

**Before you add liquidity to a Solana pool, know the answer: will fee income beat impermanent loss — or would HODL have paid more?**

LP Lens is a free, mobile-first static web app for the [Long Tail hackathon](https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data/) (CoinGecko API × Superteam, Solana — Trading & Financial Markets track). It uses **live CoinGecko Onchain data** for Solana pools (Raydium, Orca, Meteora and more) and simulates your LP position before you commit funds.

> **Live demo:** https://manoj8875.github.io/solana-lp-planner/
> **Demo video (≤3 min):** https://youtu.be/Ym8mWVX3X6M
> **Not financial advice.** All numbers are estimates from public data and stated assumptions.

## What it does

1. **Pool picker** — trending Solana pools, pair search (e.g. `SOL/USDC`), or paste any pool address.
2. **Pool detail** — live price, 24h volume, liquidity, fee tier, estimated 24h fees.
3. **LP simulator** — enter your investment and holding period (7 / 30 / 90 days), move the price-change slider (-50% … +100%) and see fee income vs impermanent loss vs HODL, with a P&L-vs-price-change chart.
4. **Pool compare** — the same pair across 2–3 pools, side by side.
5. **Risk panel** — what impermanent loss is, every assumption behind the numbers, and the limits of the estimate.

## How CoinGecko API is used

All pool data comes from the **CoinGecko Onchain API** (`https://api.coingecko.com/api/v3/onchain`, network `solana`):

| Endpoint | Used for |
|---|---|
| `GET /networks/solana/trending_pools` | Trending pools list |
| `GET /networks/solana/pools` | Top Solana pools |
| `GET /networks/solana/pools/{address}` | Pool detail (price, volume, liquidity) |
| `GET /networks/solana/pools/{address}/ohlcv/day` | Price history chart |
| `GET /search/pools?query=…` | Pair / pool search |

CoinGecko Onchain now returns `401` without a key, so without a key the app shows clearly-labelled demo data. Paste a free CoinGecko Demo or Analyst key in Settings to enable live data — it is stored only in your browser's `localStorage` and sent only to `api.coingecko.com`. No key is ever shipped in the code or the repo. Data is cached client-side for 60 seconds.

## How Solana is used

LP Lens reads **live Solana onchain pool data** — pool addresses, DEX pools (Raydium / Orca / Meteora / others), prices, volumes and liquidity on Solana mainnet — through CoinGecko's onchain index. No wallet connection and no SOL are needed for the planner; it is a read-only decision tool. (Paper-trading style simulation only — nothing here executes a transaction.)

## The math

For a 50/50 pool where the quote token is stable (e.g. USDC), with price ratio `r = newPrice / oldPrice` and investment `X`:

- **HODL value** = `X · (1 + r) / 2`
- **LP value (before fees)** = `X · √r`
- **Impermanent loss** = `2·√r / (1 + r) − 1` (vs HODL)
- **Fee income** = `(X / poolLiquidityUSD) · volume24hUSD · fee% · days`
- **Net LP value** = `X · √r + feeIncome`

Known checks: `r = 1` → IL 0%; `r = 2` or `r = 0.5` → IL ≈ −5.72%; `r = 4` or `r = 0.25` → IL −20%.

### Assumptions (shown in the app)

- Fees = your share of the pool × 24h volume × fee tier × days; no compounding; 24h volume held constant over the holding period.
- Price moves uniformly; only the base token's price changes.
- Fee tier: CoinGecko often does not publish it, so you pick a tier (0.01% / 0.05% / 0.25% / 0.3% / 1%, default 0.25%); the API value is used when present.
- Concentrated-liquidity (CLMM) range effects are **not** modelled — this is a full-range estimate.

## Run it locally

No build step, no backend, no install. Any static server works:

```bash
# from the repo root
python3 -m http.server 8000
# open http://localhost:8000
```

Or just open `index.html` in a browser (without a key it shows clearly-labelled demo data; paste a free CoinGecko Demo/Analyst key in Settings for live data).

### Tests

```bash
node tests/math.test.js   # IL / fee / HODL unit tests — must all pass
```

## Screenshots

| Trending pools (live data) | LP simulator (live data) |
|---|---|
| ![Trending Solana pools with live prices, volumes and 24h changes](screenshots/05-desktop-live.png) | ![LP simulator: fee income vs impermanent loss vs HODL, with P&L chart](screenshots/06-desktop-live-simulator.png) |
| **Mobile** | **Demo mode (no key)** |
| ![Mobile view of the trending pools list](screenshots/03-mobile-trending.png) | ![Demo data fallback with a clear on-screen banner](screenshots/01-desktop-trending.png) |

Demo video (≤3 min): _https://youtu.be/Ym8mWVX3X6M_

## Attribution

Market data by [CoinGecko](https://www.coingecko.com/) — "Data by CoinGecko" is also shown in the app footer. Built for the Long Tail hackathon (CoinGecko API × Superteam Earn, Solana). Not affiliated with CoinGecko, Superteam, Raydium, Orca or Meteora.

## License

MIT — see [LICENSE](LICENSE).
