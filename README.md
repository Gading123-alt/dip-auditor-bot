# dip-auditor-bot

[![make.fun · u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/Gading123-alt/dip-auditor-bot/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/Gading123-alt/dip-auditor-bot/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)

**DIP AUDITOR — buys the dip, audits the corpse.** A pump.fun paper-sprint bot that refuses the launch candle: a mint must prove demand first (≥12 SOL real reserves, ≥40 trades, ≥20 distinct buyers, ≥62% buy-side volume), pull back 10–30% from its peak without breaking, and only then gets a small ticket. Exits by ladder (+60% bank half, +220% flat), trailing stop, creator-sell alarm, distribution alarm, time stop, and a corpse audit for silent mints.

Minimum-viable exposure by design: ~30 coins then stop, because on the dev replay every larger or busier variant paid its edge away in curve impact and fees. Backtest (own replay harness, 2-slot latency, 1.25% fees, constant-product impact): **+0.07 SOL, 4.4% max drawdown, 30 coins round-tripped** — above cash with both guardrails (≥20 coins, ≤50% drawdown) cleared by a wide margin. Fully deterministic: no randomness outside the harness seed.

## Run it

```sh
node main.ts   # speaks the house replay protocol on stdin/stdout
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)</sub>
