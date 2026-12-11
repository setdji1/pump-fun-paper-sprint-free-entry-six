# Paper Sprint Bot

[![make.fun](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![rank](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/setdji1/pump-fun-paper-sprint-free-entry-six/rank.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![reward](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/setdji1/pump-fun-paper-sprint-free-entry-six/reward.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)

A paper-trading bot for [make.fun's Pump.fun Paper Sprint: Free Entry, Six Hours, Top 10 Paid bounty](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c) ($2 in USDC).

## Strategy

The bot trades pump.fun bonding curves on a replay of real Solana chain data with 10 SOL of paper capital. It buys young curves that show genuine, accelerating buy pressure from many distinct wallets, sizes in small (one 0.02 SOL buy per position, no pyramiding), and exits fast on the first sign of trouble: a stop loss, a trailing stop, fading inflow, one very large single sell, or a time limit. Tiny probe round trips (0.01 SOL) keep the run above the 20-coin guardrail when few momentum signals fire.

See `strategy.ts` for the full description and parameters.

## Local backtest (dev window)

Using the kit's offline simulator on the frozen dev window:

- Net PnL: **-0.094 SOL** (without failed txs: -0.094 SOL; at 2x fees: -0.157 SOL)
- Fills: 228 · coins traded: 61 · round trips: 114 · max drawdown: 0.0094
- Deterministic: two runs on the same seed produce identical results.

## Layout

- `main.ts` — entrypoint (`node /bot/main.ts`)
- `strategy.ts` — the strategy
- `vendor/makefun-bot.ts` — the kit's SDK shim, vendored byte for byte

## License

MIT — see [LICENSE](LICENSE).
