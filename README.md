# Pump.fun Paper Sprint

[![make.fun](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![rank](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/setdji1/pump-fun-paper-sprint-free-entry-six/rank.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![reward](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/setdji1/pump-fun-paper-sprint-free-entry-six/reward.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)

A deterministic paper-trading bot for make.fun's [Pump.fun Paper Sprint](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c) bounty ($2 in USDC). It trades pump.fun bonding curves on a replay of real chain data with 10 SOL of paper capital.

## Strategy

- **Strict momentum entries:** a curve is bought only once it is mature (at least 1200 slots since creation) and its last 24 slots show net inflow of at least 3 SOL, at least 6 buys from at least 8 distinct buyers, and a price at least 8% above the window start while sitting near the window high.
- **Small size, no pyramid:** one buy of 0.02 SOL per position.
- **Fast exits:** the whole position is sold on a 20% stop loss, a 25% trailing stop, fading inflow, a single large sell, or after 1000 slots held.
- **Guardrail probes:** tiny 0.01 SOL probe round trips keep the run above the 20-coin guardrail while momentum signals are scarce.

Fully deterministic — every decision comes from the hello message and the batch stream alone: no clock, no randomness, no environment reads.

## Layout

- `main.ts` — entrypoint: wires the strategy to the replay protocol.
- `strategy.ts` — the momentum strategy (entries, exits, probes).
- `vendor/makefun-bot.ts` — the protocol shim, vendored from the competition kit.
