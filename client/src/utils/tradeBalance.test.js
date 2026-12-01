import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateBalanceAfterTrade,
  getRecordedBalanceAfterTrade,
  hasFullActualExit,
} from "./tradeBalance.js";

const closedTrade = (overrides = {}) => ({
  tradeStatus: "exited",
  exitedPrice: [{ price: 105, volume: 100 }],
  balanceAfterTrade: 1_050,
  ...overrides,
});

test("Balance After requires a fully closed trade with actual exit prices", () => {
  assert.equal(getRecordedBalanceAfterTrade(closedTrade()), 1_050);
  assert.equal(
    getRecordedBalanceAfterTrade(
      closedTrade({ tradeStatus: "live", balanceAfterTrade: 1_010 }),
    ),
    null,
  );
  assert.equal(
    getRecordedBalanceAfterTrade(
      closedTrade({ exitedPrice: [{ price: 105, volume: 40 }] }),
    ),
    null,
  );
  assert.equal(
    getRecordedBalanceAfterTrade(
      closedTrade({ exitedPrice: [{ price: 105, volume: 100 }], balanceAfterTrade: null }),
    ),
    null,
  );
});

test("planned take-profit or stop-loss prices are not actual exits", () => {
  assert.equal(
    hasFullActualExit({
      tradeStatus: "exited",
      takeProfitPrice: 110,
      stoplossPrice: 95,
      exitedPrice: [],
    }),
    false,
  );
  assert.equal(
    hasFullActualExit(
      closedTrade({ exitedPrice: [{ price: 0, volume: 100 }] }),
    ),
    false,
  );
});

test("Balance After adds realized P&L only for a fully closed capital trade", () => {
  assert.equal(
    calculateBalanceAfterTrade({
      trade: closedTrade(),
      currentBalance: 1_000,
      realizedPnl: 50,
      isCapitalTrade: true,
    }),
    1_050,
  );
  assert.equal(
    calculateBalanceAfterTrade({
      trade: { tradeStatus: "live", exitedPrice: [{ price: 105, volume: 50 }] },
      currentBalance: 1_000,
      realizedPnl: 50,
      isCapitalTrade: true,
    }),
    1_000,
  );
  assert.equal(
    calculateBalanceAfterTrade({
      trade: closedTrade(),
      currentBalance: 1_000,
      realizedPnl: 50,
      isCapitalTrade: false,
    }),
    1_000,
  );
});
