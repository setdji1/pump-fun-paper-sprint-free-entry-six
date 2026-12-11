# Pump.fun Paper Sprint

[![make.fun bounty](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![rank](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/setdji1/pump-fun-paper-sprint-free-entry-six/rank.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![reward](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/setdji1/pump-fun-paper-sprint-free-entry-six/reward.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)

A paper-trading bot for the [Pump.fun Paper Sprint](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c) bounty on make.fun. It trades pump.fun tokens with 10 SOL of paper money on a replay of real chain data — no real funds move.

## How it trades

- **Strict momentum entries.** A coin only gets bought when, over the last 24 slots, it pulled in at least 3 SOL net, saw at least 6 buys from at least 8 different buyers, climbed at least 8%, and still sits within 5% of its window high — on a curve at least 1200 slots old. One 0.02 SOL buy per position, no pyramiding, at most 5 open positions.
- **Quick exits.** Every position is sold in full on the first of: a 20% stop loss, a 25% trailing stop (armed once the position is up 5%), net outflow over the last 24 slots, a single sell of 1 SOL or more on that coin, or a 1000-slot hold limit.
- **Small probes.** When momentum signals are scarce, the bot places a 0.01 SOL probe round trip on a fresh, active coin, so it keeps clearing the 20-coin round-trip guardrail. Probes exit after 40 slots at most.
- **Fully deterministic.** No clock, no randomness — every decision comes only from the hello message and the batch stream, so two runs produce identical action logs.

## Run

```sh
node main.ts
```

`main.ts` speaks the `agent-fun/replay/v2` protocol over stdin/stdout; the wire handling lives in `vendor/makefun-bot.ts` and the trading logic in `strategy.ts`.
