// Pump.fun Paper Sprint: strict momentum entries with tight exits.
// The grader runs `node /bot/main.ts`; the strategy lives in strategy.ts and the SDK shim is
// vendored byte for byte at vendor/makefun-bot.ts.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
