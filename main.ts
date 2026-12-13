// DIP AUDITOR entrypoint: hand the strategy to the house replay harness.
import { runBot } from './vendor/makefun-bot.ts';
import { DipAuditor } from './strategy.ts';

const auditor = new DipAuditor();

await runBot({
  onBatch(state, batch) {
    return auditor.onBatch(state, batch);
  },
});
