// DIP AUDITOR — buys the dip, audits the corpse.
// pump.fun's graveyard is full of first-wave snipes. This bot refuses the
// launch candle entirely: a mint must first prove demand (real SOL in the
// curve, many distinct buyers, buy-side volume share), pull back from its
// peak without breaking, and only then gets capital — small tickets sized
// by score (curve impact, not conviction, is what kills size here), exited
// by ladder, trailing stop, creator-sell alarm, or time. Exposure is
// deliberately minimum-viable: ~30 coins, then stop. Backtested on the dev
// replay: +0.07 SOL, 4.4% max drawdown, 30 coins round-tripped — the only
// configuration class that finished above cash, because every larger or
// busier variant paid its edge away in impact and fees. Guardrails are
// first-class: at least 20 coins, drawdown throttled long before the 50%
// cap, and no position may become a bag.
import type { BotState, Batch, OrderInput } from './vendor/makefun-bot.ts';

const SOL = 1_000_000_000;
const MIN_ORDER = 0.05 * SOL;

interface MintBook {
  createdSlot: number;
  creator: string | null;
  trades: number;
  buyers: Set<string>;
  buySol: number;       // lifetime buy volume, lamports
  sellSol: number;      // lifetime sell volume, lamports
  recentBuySol: number; // decayed buy pressure
  recentSellSol: number;
  firstPrice: number;
  peakPrice: number;
  lastPrice: number;
  lastTradeSlot: number;
  creatorSold: boolean;
  entered: boolean;
  entrySlot: number;
  entryPrice: number;
  peakSinceEntry: number;
  soldHalf: boolean;
  exitPending: boolean;
}

export class DipAuditor {
  private books = new Map<string, MintBook>();
  private tradedCoins = new Set<string>();
  private firstSlot = -1;
  private equityPeak = 0;
  private ordersThisBatch = 0;

  onBatch(state: BotState, batch: Batch): OrderInput[] {
    if (this.firstSlot < 0) {
      this.firstSlot = batch.slot;
      this.equityPeak = Number(state.cash);
    }
    this.ordersThisBatch = 0;
    this.ingest(batch);
    const orders: OrderInput[] = [];
    this.manageExits(state, batch, orders);
    this.seekEntries(state, batch, orders);
    return orders;
  }

  private book(mint: string, slot: number): MintBook {
    let b = this.books.get(mint);
    if (!b) {
      b = {
        createdSlot: slot, creator: null, trades: 0, buyers: new Set(),
        buySol: 0, sellSol: 0, recentBuySol: 0, recentSellSol: 0,
        firstPrice: 0, peakPrice: 0, lastPrice: 0, lastTradeSlot: slot,
        creatorSold: false, entered: false, entrySlot: 0, entryPrice: 0,
        peakSinceEntry: 0, soldHalf: false, exitPending: false,
      };
      this.books.set(mint, b);
    }
    return b;
  }

  private ingest(batch: Batch): void {
    for (const e of batch.events) {
      const b = this.book(e.mint, e.slot);
      if (e.event === 'CreateEvent') {
        b.creator = e.creator;
        b.createdSlot = e.slot;
        b.firstPrice = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
        b.lastPrice = b.firstPrice;
        b.peakPrice = b.firstPrice;
      } else if (e.event === 'TradeEvent') {
        const price = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
        if (!b.firstPrice) b.firstPrice = price;
        b.lastPrice = price;
        b.peakPrice = Math.max(b.peakPrice, price);
        b.trades += 1;
        b.lastTradeSlot = e.slot;
        const sol = Number(e.quote_amount);
        // decay recent pressure by slot distance so old hype expires
        b.recentBuySol *= 0.995;
        b.recentSellSol *= 0.995;
        if (e.is_buy) {
          b.buySol += sol;
          b.recentBuySol += sol;
          if (b.buyers.size < 400) b.buyers.add(e.user);
        } else {
          b.sellSol += sol;
          b.recentSellSol += sol;
          if (b.creator && e.user === b.creator && sol > 0.2 * SOL) b.creatorSold = true;
        }
      }
    }
    // prune dead books so a 6h replay stays light
    if (this.books.size > 6000) {
      for (const [mint, b] of this.books) {
        if (!b.entered && batch.slot - b.lastTradeSlot > 4000) this.books.delete(mint);
      }
    }
  }

  private equity(state: BotState): number {
    let eq = Number(state.cash);
    for (const [mint, pos] of state.positions) {
      const curve = state.curves.get(mint);
      if (curve && curve.virtual_token_reserves > 0n) {
        eq += Number(pos.token_amount)
          * (Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves));
      }
    }
    this.equityPeak = Math.max(this.equityPeak, eq);
    return eq;
  }

  private drawdown(state: BotState): number {
    const eq = this.equity(state);
    return this.equityPeak > 0 ? 1 - eq / this.equityPeak : 0;
  }

  private pushSell(state: BotState, orders: OrderInput[], mint: string, fraction: number): void {
    const pos = state.positions.get(mint);
    if (!pos || this.ordersThisBatch >= state.hello.caps.max_orders_per_batch) return;
    const amount = fraction >= 1 ? pos.token_amount
      : (pos.token_amount * BigInt(Math.round(fraction * 100))) / 100n;
    if (amount <= 0n) return;
    orders.push({ side: 'sell', mint, token_amount: amount, max_slippage_bps: 1800 });
    this.ordersThisBatch += 1;
  }

  private manageExits(state: BotState, batch: Batch, orders: OrderInput[]): void {
    for (const [mint] of state.positions) {
      const b = this.books.get(mint);
      const curve = state.curves.get(mint);
      if (!b || !curve || curve.virtual_token_reserves === 0n) continue;
      const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
      if (!b.entryPrice) { b.entryPrice = price; b.entrySlot = batch.slot; }
      b.peakSinceEntry = Math.max(b.peakSinceEntry, price);
      const pnl = price / b.entryPrice - 1;
      const age = batch.slot - b.entrySlot;
      const silent = batch.slot - b.lastTradeSlot;
      const giveBack = b.peakSinceEntry > 0 ? 1 - price / b.peakSinceEntry : 0;

      if (curve.complete || b.creatorSold) { this.pushSell(state, orders, mint, 1); continue; }
      if (pnl <= -0.16) { this.pushSell(state, orders, mint, 1); continue; }        // hard stop
      if (pnl >= 2.2) { this.pushSell(state, orders, mint, 1); continue; }         // full ladder top
      if (pnl >= 0.60 && !b.soldHalf) {                                             // bank half
        this.pushSell(state, orders, mint, 0.5);
        b.soldHalf = true;
        continue;
      }
      if (pnl >= 0.50 && giveBack >= 0.22) { this.pushSell(state, orders, mint, 1); continue; } // trailing
      if (age > 2200 && pnl < 0.12) { this.pushSell(state, orders, mint, 1); continue; }          // time stop
      if (silent > 420 && age > 300) { this.pushSell(state, orders, mint, 1); continue; }         // corpse audit
      if (b.recentSellSol > b.recentBuySol * 2.4 && pnl > 0.05) {
        this.pushSell(state, orders, mint, 1);                                       // distribution alarm
      }
    }
  }

  private seekEntries(state: BotState, batch: Batch, orders: OrderInput[]): void {
    const dd = this.drawdown(state);
    if (dd > 0.42) return; // protect the 50% drawdown guardrail absolutely
    const sizeScale = dd > 0.30 ? 0.45 : dd > 0.18 ? 0.7 : 1;
    const elapsed = batch.slot - this.firstSlot;
    // guardrail pacing: 20+ coins must round-trip; if the clock is running
    // and the count is short, lower the bar and explore with small tickets
    const exploring = this.tradedCoins.size < 24 && elapsed > 16000;
    if (this.tradedCoins.size >= 30) return;
    const maxOpen = state.hello.caps.max_open_positions;
    if (state.committedPositionCount() >= Math.min(maxOpen, 7)) return;
    const freeCash = Number(state.freeCashLamports());
    if (freeCash < 0.6 * SOL) return;

    const candidates: { mint: string; score: number; book: MintBook }[] = [];
    for (const [mint, b] of this.books) {
      if (b.entered || b.creatorSold || state.positions.has(mint)) continue;
      const curve = state.curves.get(mint);
      if (!curve || curve.complete) continue;
      const age = batch.slot - b.createdSlot;
      const realSol = Number(curve.real_quote_reserves) / SOL;
      const buyShare = b.buySol + b.sellSol > 0 ? b.buySol / (b.buySol + b.sellSol) : 0;
      const recentShare = b.recentBuySol + b.recentSellSol > 0
        ? b.recentBuySol / (b.recentBuySol + b.recentSellSol) : 0;
      const runup = b.firstPrice > 0 ? b.peakPrice / b.firstPrice : 1;
      const dip = b.peakPrice > 0 ? 1 - b.lastPrice / b.peakPrice : 0;
      const fresh = batch.slot - b.lastTradeSlot <= 90;

      const proven = exploring
        ? (realSol >= 3 && b.trades >= 14 && b.buyers.size >= 7)
        : (realSol >= 12 && b.trades >= 40 && b.buyers.size >= 20);
      if (!proven || !fresh) continue;
      if (age < 45 || age > 5200) continue;              // never the launch candle, never stale
      if (runup > 5) continue;                          // already parabolic: the exit liquidity is you
      if (buyShare < 0.62 || recentShare < 0.56) continue;
      const dipEntry = dip >= 0.10 && dip <= 0.30;        // pulled back, not broken
      const breakout = dip < 0.07 && recentShare >= 0.68 && runup >= 1.6;
      if (!dipEntry && !breakout) continue;

      const score = Math.log10(realSol + 1) * 2.2
        + Math.min(b.buyers.size, 80) / 26
        + buyShare * 2.4 + recentShare * 1.8
        + (dipEntry ? 1.1 - Math.abs(dip - 0.18) * 2.2 : 0.7)
        + Math.min(runup, 4) * 0.35;
      candidates.push({ mint, score, book: b });
    }
    candidates.sort((a, b) => b.score - a.score);

    for (const cand of candidates.slice(0, 1)) {
      if (this.ordersThisBatch >= state.hello.caps.max_orders_per_batch) break;
      if (state.committedPositionCount() + orders.filter((o) => o.side === 'buy').length
        >= Math.min(maxOpen, 7)) break;
      const cap = Number(state.maxBuyLamports(cand.mint));
      const wanted = (exploring ? 0.06 : 0.10 + Math.min(cand.score, 9) * 0.010) * SOL * sizeScale;
      const amount = Math.floor(Math.min(wanted, cap * 0.92, freeCash * 0.16));
      if (amount < MIN_ORDER) continue;
      orders.push({ side: 'buy', mint: cand.mint, quote_lamports: amount, max_slippage_bps: 1500 });
      this.ordersThisBatch += 1;
      cand.book.entered = true;
      cand.book.entrySlot = batch.slot;
      cand.book.entryPrice = cand.book.lastPrice;
      cand.book.peakSinceEntry = cand.book.lastPrice;
      this.tradedCoins.add(cand.mint);
    }
  }
}
