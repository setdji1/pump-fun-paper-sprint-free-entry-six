// main.ts — titik masuk bot: menyambungkan strategi ke protokol replay.
//
// Semua urusan kabel (membaca hello/batch/done dari stdin, menulis satu
// balasan per batch ke stdout) diurus shim vendor; file ini hanya membuat
// satu meja strategi lalu menyerahkan tiap batch kepadanya. Diagnostik
// ditulis ke stderr supaya stdout tetap bersih untuk balasan ke harness.

import { runBot } from './vendor/makefun-bot.ts';
import { SprintDesk } from './strategy.ts';

const desk = new SprintDesk();

await runBot({
  onBatch(state, batch) {
    return desk.decide(state, batch);
  },
  onDone(state, done) {
    console.error(
      `done: ${done.reason}, cash=${state.cash}, positions=${state.positions.size}`,
    );
  },
});
