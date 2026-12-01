import assert from "node:assert/strict";
import test from "node:test";
import {
  getEquityCurveData,
  getPnlChartData,
  getPnlDomain,
  getPnlExtremes,
} from "./chartData.js";

test("a single filtered trade produces its persisted start and post-trade balances", () => {
  const data = getEquityCurveData([
    {
      tradeStatus: "closed",
      tradeNumber: 18,
      dateTime: "2026-11-29T10:00:00.000Z",
      pnl: -25,
      balanceAfterTrade: 9975,
    },
  ]);

  assert.deepEqual(
    data.map(({ x, y, label }) => ({ x, y, label })),
    [
      { x: 17, y: 10000, label: "Starting balance" },
      { x: 18, y: 9975, label: "Trade #18" },
    ],
  );
});

test("equity curve does not fabricate balances when persisted data is absent", () => {
  assert.deepEqual(
    getEquityCurveData([{ tradeStatus: "closed", tradeNumber: 1, pnl: -25 }]),
    [],
  );
});

test("P&L chart uses actual values for domain and best/worst trade", () => {
  const data = getPnlChartData([
    { tradeStatus: "closed", pnl: -25 },
    { tradeStatus: "closed", pnl: null },
    { tradeStatus: "closed", pnl: "invalid" },
    { tradeStatus: "live", pnl: 1000 },
  ]);
  const domain = getPnlDomain(data);

  assert.deepEqual(data, [{ tradeNumber: 1, pnl: -25 }]);
  assert.deepEqual(getPnlExtremes(data), { bestTrade: -25, worstTrade: -25 });
  assert.ok(domain[0] < -25);
  assert.equal(domain[1], 0);
});

test("P&L extremes are unavailable for an empty dataset", () => {
  assert.deepEqual(getPnlChartData([]), []);
  assert.deepEqual(getPnlExtremes([]), { bestTrade: null, worstTrade: null });
});
