// strategy.ts — otak paper-trading untuk Pump.fun Paper Sprint.
//
// Idenya sederhana: uang kertas 10 SOL, lima slot posisi, dua macam dagangan.
// Dagangan "lonjakan" mengejar koin yang sedang ramai dibeli: arus masuk
// deras, pembeli banyak, harga menanjak dan nempel di titik tertinggi
// jendelanya. Dagangan "sondasi" berukuran kecil menjaga bot tetap menyentuh
// cukup banyak koin berbeda ketika sinyal lonjakan sedang sepi, karena
// penjaga (guardrail) menuntut putaran penuh di sedikitnya 20 koin.
//
// Semuanya deterministik: tidak ada jam, tidak ada acak. Yang dibaca hanya
// hello dan aliran batch dari harness. Semua ambang di bawah ditulis sebagai
// bilangan bulat (bigint) supaya perbandingan harga tidak pernah memakai
// pecahan desimal.

import type { Batch, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

const LAMPORTS = 1_000_000_000n;

// --- ambang strategi (nilai-nilai ini yang dijaga tetap sama) ---
const WINDOW_SLOTS = 24;
const MIN_CURVE_AGE = 1200;
const MIN_WINDOW_BUYS = 6;
const MIN_WINDOW_BUYERS = 8;
const MIN_NET_INFLOW = 3n * LAMPORTS;
const RISE_NUM = 108n; // harga naik >= 8% ...
const RISE_DEN = 100n;
const NEAR_TOP_NUM = 95n; // ... dan >= 95% dari harga tertinggi jendela
const NEAR_TOP_DEN = 100n;
const SURGE_SIZE = 20_000_000n; // satu beli lonjakan: 0,02 SOL
const PROBE_SIZE = 10_000_000n; // satu beli sondasi: 0,01 SOL
const STOP_NUM = 80n; // jual kalau nilai posisi < 80% biaya
const STOP_DEN = 100n;
const ARM_NUM = 105n; // trailing stop mulai berjaga saat nilai +5% ...
const ARM_DEN = 100n;
const TRAIL_NUM = 75n; // ... lalu jual kalau turun 25% dari puncak
const TRAIL_DEN = 100n;
const HOLD_SURGE = 1000; // batas pegang lonjakan, dalam slot
const HOLD_PROBE = 40; // batas pegang sondasi, dalam slot
const BIG_DUMP = 1n * LAMPORTS; // satu sell >= 1 SOL di koin yang dipegang
const PROBE_TARGET = 20; // koin berbeda yang harus sudah putaran penuh
const SLIPPAGE_BPS = 500;
const SWEEP_EVERY = 64; // tiap sekian batch, bereskan catatan koin lama

// Satu perdagangan di kurva, sesudah perdagangan itu terjadi.
interface Tick {
  slot: number;
  flow: bigint; // +sol kalau beli, -sol kalau jual
  buyer: string | null; // dompet pembeli, hanya kalau beli
  top: bigint; // virtual quote reserves sesudah perdagangan
  bottom: bigint; // virtual token reserves sesudah perdagangan
}

// Yang diingat tentang satu kurva.
interface CurveNote {
  born: number | null; // slot CreateEvent; null kalau pertama terlihat dari trade
  gone: boolean; // CompleteEvent sudah datang
  ticks: Tick[]; // hanya perdagangan di jendela terakhir yang disimpan
}

// Satu posisi yang sedang dipegang, berikut puncak nilainya.
interface OpenBook {
  enteredAt: number; // slot saat beli terisi
  probe: boolean; // sondasi atau lonjakan
  peakTop: bigint; // puncak rasio nilai/biaya, sebagai pecahan ...
  peakBottom: bigint; // ... peakTop / peakBottom
}

export class SprintDesk {
  readonly #notes = new Map<Pubkey, CurveNote>();
  readonly #open = new Map<Pubkey, OpenBook>();
  readonly #bought = new Set<Pubkey>();
  readonly #sold = new Set<Pubkey>();
  readonly #roundTripped = new Set<Pubkey>();
  readonly #sent = new Map<string, { mint: Pubkey; probe: boolean }>();
  readonly #dumped = new Set<Pubkey>();
  #batches = 0;

  // Satu batch masuk, daftar order keluar. Urutan kerja: serap hasil order
  // lama, serap kejadian baru, rapikan catatan, perbarui puncak posisi,
  // putuskan jual dulu, baru putuskan beli.
  decide(state: BotState, batch: Batch): OrderInput[] {
    this.#batches++;
    this.#dumped.clear();
    this.#takeFills(batch);
    this.#takeEvents(batch);
    this.#sweepStale(batch);
    this.#syncOpen(state, batch);
    this.#refreshPeaks(state);
    const sells = this.#exits(state, batch);
    const buys = this.#entries(state, batch);
    return [...sells, ...buys];
  }

  // --- menyerap ---

  #note(mint: Pubkey): CurveNote {
    let note = this.#notes.get(mint);
    if (note === undefined) {
      note = { born: null, gone: false, ticks: [] };
      this.#notes.set(mint, note);
    }
    return note;
  }

  #takeFills(batch: Batch): void {
    for (const f of batch.fills) {
      const sent = this.#sent.get(f.client_id);
      if (sent !== undefined) this.#sent.delete(f.client_id);
      if (f.status !== 'filled') continue;
      if (f.side === 'buy') {
        this.#bought.add(f.mint);
        if (sent !== undefined) {
          this.#open.set(f.mint, {
            enteredAt: f.slot,
            probe: sent.probe,
            peakTop: 0n,
            peakBottom: 1n,
          });
        }
      } else {
        this.#sold.add(f.mint);
        this.#open.delete(f.mint);
        if (this.#bought.has(f.mint)) this.#roundTripped.add(f.mint);
      }
    }
  }

  #takeEvents(batch: Batch): void {
    const touched = new Set<Pubkey>();
    for (const e of batch.events) {
      touched.add(e.mint);
      if (e.event === 'CreateEvent') {
        this.#note(e.mint).born = e.slot;
      } else if (e.event === 'TradeEvent') {
        const amount = BigInt(e.sol_amount);
        this.#note(e.mint).ticks.push({
          slot: e.slot,
          flow: e.is_buy ? amount : -amount,
          buyer: e.is_buy ? e.user : null,
          top: BigInt(e.virtual_quote_reserves),
          bottom: BigInt(e.virtual_token_reserves),
        });
        if (!e.is_buy && amount >= BIG_DUMP) this.#dumped.add(e.mint);
      } else {
        this.#note(e.mint).gone = true;
      }
    }
    // Buang perdagangan yang sudah keluar dari jendela 24 slot.
    const edge = batch.slot - WINDOW_SLOTS + 1;
    for (const mint of touched) {
      const note = this.#notes.get(mint);
      if (note !== undefined && note.ticks.length > 0) {
        note.ticks = note.ticks.filter((t) => t.slot >= edge);
      }
    }
  }

  // Sesekali buang catatan koin yang tidak pernah terlihat lahir (umurnya
  // memang tidak bisa dipastikan) dan sudah lama tidak ada kabar, supaya
  // peta tidak membesar tanpa batas. Koin yang pernah tercatat lahirnya
  // tetap disimpan: umurnya masih berguna nanti.
  #sweepStale(batch: Batch): void {
    if (this.#batches % SWEEP_EVERY !== 0) return;
    for (const [mint, note] of this.#notes) {
      if (note.ticks.length === 0 && note.born === null && !this.#open.has(mint)) {
        this.#notes.delete(mint);
      }
    }
  }

  // Samakan buku posisi dengan akun terbaru: posisi yang sudah tidak ada
  // (dijual, selesai, atau di-flatten harness) keluar dari buku. Kalau ada
  // posisi yang bukunya hilang entah kenapa, buatkan buku darurat supaya
  // aturan keluar tetap menjaganya.
  #syncOpen(state: BotState, batch: Batch): void {
    for (const mint of [...this.#open.keys()]) {
      if (!state.positions.has(mint)) this.#open.delete(mint);
    }
    for (const mint of state.positions.keys()) {
      if (!this.#open.has(mint)) {
        this.#open.set(mint, { enteredAt: batch.slot, probe: false, peakTop: 0n, peakBottom: 1n });
      }
    }
  }

  // Puncak nilai tiap posisi: nilai sekarang = token * quote / token-reserve,
  // dibandingkan terhadap biaya (termasuk fee). Disimpan sebagai pecahan
  // supaya tidak ada pembulatan desimal.
  #refreshPeaks(state: BotState): void {
    for (const [mint, book] of this.#open) {
      const curve = state.curves.get(mint);
      const hold = state.positions.get(mint);
      if (curve === undefined || hold === undefined) continue;
      if (curve.virtual_token_reserves === 0n || hold.cost_lamports === 0n) continue;
      const top = hold.token_amount * curve.virtual_quote_reserves;
      const bottom = curve.virtual_token_reserves * hold.cost_lamports;
      if (top * book.peakBottom > book.peakTop * bottom) {
        book.peakTop = top;
        book.peakBottom = bottom;
      }
    }
  }

  // --- keluar ---

  // Arus bersih koin ini di jendela terakhir (negatif = uang keluar).
  #windowFlow(mint: Pubkey, slot: number): bigint {
    const note = this.#notes.get(mint);
    if (note === undefined) return 0n;
    const edge = slot - WINDOW_SLOTS + 1;
    let flow = 0n;
    for (const t of note.ticks) if (t.slot >= edge) flow += t.flow;
    return flow;
  }

  // Tiap posisi dicek lima pintu keluar; cukup satu yang terbuka, jual semua.
  // Urutan cek di sini: kelamaan pegang, stop loss, trailing, arus memudar,
  // lalu ada yang buang besar-besaran.
  #exits(state: BotState, batch: Batch): OrderInput[] {
    const out: OrderInput[] = [];
    for (const [mint, book] of this.#open) {
      const hold = state.positions.get(mint);
      const curve = state.curves.get(mint);
      if (hold === undefined || curve === undefined || curve.complete) continue;
      if (curve.virtual_token_reserves === 0n || hold.cost_lamports === 0n) continue;
      const top = hold.token_amount * curve.virtual_quote_reserves;
      const bottom = curve.virtual_token_reserves * hold.cost_lamports;
      const heldLong = batch.slot - book.enteredAt > (book.probe ? HOLD_PROBE : HOLD_SURGE);
      const stoppedOut = STOP_DEN * top < STOP_NUM * bottom;
      const armed = book.peakTop * ARM_DEN >= book.peakBottom * ARM_NUM;
      const trailedOff = armed && TRAIL_DEN * top * book.peakBottom < TRAIL_NUM * book.peakTop * bottom;
      const faded = this.#windowFlow(mint, batch.slot) < 0n;
      const dumped = this.#dumped.has(mint);
      if (heldLong || stoppedOut || trailedOff || faded || dumped) {
        out.push({
          side: 'sell',
          mint,
          token_amount: hold.token_amount,
          max_slippage_bps: SLIPPAGE_BPS,
        });
      }
    }
    return out;
  }

  // --- masuk ---

  #pendingBuys(state: BotState): number {
    let n = 0;
    for (const p of state.pending.values()) if (p.order.side === 'buy') n++;
    return n;
  }

  #hasPendingBuy(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) {
      if (p.order.side === 'buy' && p.order.mint === mint) return true;
    }
    return false;
  }

  // Ringkasan jendela satu koin: arus bersih, jumlah beli, pembeli berbeda,
  // harga di awal jendela, dan harga tertinggi di jendela.
  #windowStats(note: CurveNote, edge: number): {
    flow: bigint;
    buys: number;
    buyers: number;
    firstTop: bigint;
    firstBottom: bigint;
    highTop: bigint;
    highBottom: bigint;
  } | null {
    let flow = 0n;
    let buys = 0;
    const buyers = new Set<string>();
    let firstTop = 0n;
    let firstBottom = 0n;
    let highTop = 0n;
    let highBottom = 1n;
    let seen = false;
    for (const t of note.ticks) {
      if (t.slot < edge) continue;
      if (!seen) {
        firstTop = t.top;
        firstBottom = t.bottom;
        seen = true;
      }
      if (t.bottom > 0n && t.top * highBottom > highTop * t.bottom) {
        highTop = t.top;
        highBottom = t.bottom;
      }
      flow += t.flow;
      if (t.buyer !== null) {
        buys++;
        buyers.add(t.buyer);
      }
    }
    if (!seen) return null;
    return { flow, buys, buyers: buyers.size, firstTop, firstBottom, highTop, highBottom };
  }

  // Koin-koin yang lolos semua syarat lonjakan, diurutkan dari arus bersih
  // terbesar (lalu jumlah beli, lalu alamat mint supaya imbangnya tetap).
  #surgeShortlist(state: BotState, batch: Batch): Pubkey[] {
    const edge = batch.slot - WINDOW_SLOTS + 1;
    const ranked: { mint: Pubkey; flow: bigint; buys: number }[] = [];
    for (const [mint, note] of this.#notes) {
      if (note.gone) continue;
      if (state.positions.has(mint)) continue;
      if (this.#hasPendingBuy(state, mint)) continue;
      if (note.born === null || batch.slot - note.born < MIN_CURVE_AGE) continue;
      const stats = this.#windowStats(note, edge);
      if (stats === null) continue;
      if (stats.buys < MIN_WINDOW_BUYS) continue;
      if (stats.buyers < MIN_WINDOW_BUYERS) continue;
      if (stats.flow < MIN_NET_INFLOW) continue;
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      if (curve.virtual_token_reserves === 0n) continue;
      const nowTop = curve.virtual_quote_reserves;
      const nowBottom = curve.virtual_token_reserves;
      // Harga sekarang naik >= 8% dari harga awal jendela.
      if (nowTop * stats.firstBottom * RISE_DEN < stats.firstTop * nowBottom * RISE_NUM) continue;
      // Harga sekarang >= 95% dari harga tertinggi jendela.
      if (nowTop * stats.highBottom * NEAR_TOP_DEN < stats.highTop * nowBottom * NEAR_TOP_NUM) continue;
      if (state.maxBuyLamports(mint) < SURGE_SIZE) continue;
      ranked.push({ mint, flow: stats.flow, buys: stats.buys });
    }
    ranked.sort((a, b) => {
      if (a.flow !== b.flow) return a.flow > b.flow ? -1 : 1;
      if (a.buys !== b.buys) return b.buys - a.buys;
      return a.mint < b.mint ? -1 : a.mint > b.mint ? 1 : 0;
    });
    return ranked.map((r) => r.mint);
  }

  // Satu koin untuk sondasi: yang paling ramai diperdagangkan di jendela
  // terakhir di antara koin yang belum pernah dibeli sama sekali.
  #probePick(state: BotState, batch: Batch): Pubkey | undefined {
    const edge = batch.slot - WINDOW_SLOTS + 1;
    let best: { mint: Pubkey; ticks: number; flow: bigint } | null = null;
    for (const [mint, note] of this.#notes) {
      if (note.gone) continue;
      if (state.positions.has(mint)) continue;
      if (this.#hasPendingBuy(state, mint)) continue;
      if (this.#bought.has(mint)) continue;
      let ticks = 0;
      let flow = 0n;
      for (const t of note.ticks) {
        if (t.slot < edge) continue;
        ticks++;
        flow += t.flow;
      }
      if (ticks < 2) continue;
      if (state.maxBuyLamports(mint) < PROBE_SIZE) continue;
      if (
        best === null ||
        ticks > best.ticks ||
        (ticks === best.ticks && (flow > best.flow || (flow === best.flow && mint < best.mint)))
      ) {
        best = { mint, ticks, flow };
      }
    }
    return best?.mint;
  }

  // Beli lonjakan dulu sampai slot posisi habis; kalau tidak ada satu pun
  // yang lolos dan putaran penuh masih di bawah target, sondasi satu koin.
  #entries(state: BotState, batch: Batch): OrderInput[] {
    const out: OrderInput[] = [];
    const cap = state.hello.caps.max_open_positions;
    let free = cap - state.positions.size - this.#pendingBuys(state);
    if (free <= 0) return out;
    let cash = state.freeCashLamports();
    const fee = state.txFeeLamports();
    for (const mint of this.#surgeShortlist(state, batch)) {
      if (free <= 0) break;
      if (cash < SURGE_SIZE + fee) break;
      const id = state.clientId();
      this.#sent.set(id, { mint, probe: false });
      out.push({ side: 'buy', client_id: id, mint, quote_lamports: SURGE_SIZE, max_slippage_bps: SLIPPAGE_BPS });
      free--;
      cash -= SURGE_SIZE + fee;
    }
    if (out.length === 0 && this.#roundTripped.size < PROBE_TARGET && free > 0 && cash >= PROBE_SIZE + fee) {
      const pick = this.#probePick(state, batch);
      if (pick !== undefined) {
        const id = state.clientId();
        this.#sent.set(id, { mint: pick, probe: true });
        out.push({ side: 'buy', client_id: id, mint: pick, quote_lamports: PROBE_SIZE, max_slippage_bps: SLIPPAGE_BPS });
      }
    }
    return out;
  }
}
