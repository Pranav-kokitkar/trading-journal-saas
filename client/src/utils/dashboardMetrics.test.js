import assert from "node:assert/strict";
import test from "node:test";
import {
  buildKeyInsights,
  calculateTradeExcursionAnalytics,
  getNextOpenPositionCount,
  summarizeLiveTrades,
  resolveLivePriceDisplay,
} from "./dashboardMetrics.js";

test("live summary includes open positions only and sums available P&L", () => {
  const trades = [
    { _id: "open-a", tradeStatus: "live" },
    { _id: "open-b", tradeStatus: "live" },
    { _id: "closed", tradeStatus: "exited" },
    { _id: "backtest", tradeStatus: "live", tradeMode: "backtest" },
  ];
  const summary = summarizeLiveTrades(trades, {
    "open-a": { pnl: 12, r: 0.6, currentPrice: 105 },
    "open-b": { pnl: null, r: null },
    closed: { pnl: 200, r: 5 },
  });

  assert.equal(summary.openPositions, 2);
  assert.equal(summary.pricedPositions, 1);
  assert.equal(summary.totalUnrealizedPnl, 12);
  assert.equal(summary.averageUnrealizedR, 0.6);
  assert.equal(summary.pnlCoverage, "P&L available for 1 of 2 positions");
});

test("partial P&L aggregation sums valid values and counts a valid zero", () => {
  const trades = Array.from({ length: 10 }, (_, index) => ({
    _id: `open-${index}`,
    tradeStatus: "live",
  }));
  const values = [169.42, 81.25, -56.44, 505.87, 0];
  const metrics = Object.fromEntries(
    values.map((pnl, index) => [`open-${index}`, { pnl }]),
  );
  metrics["open-5"] = { pnl: Number.NaN };
  metrics["open-6"] = { pnl: " " };

  const summary = summarizeLiveTrades(trades, metrics);
  assert.equal(summary.totalUnrealizedPnl, 700.1);
  assert.equal(summary.pnlSamples, 5);
  assert.equal(summary.pnlCoverage, "P&L available for 5 of 10 positions");
});

test("open-position list loads four at a time and caps the final batch", () => {
  assert.equal(getNextOpenPositionCount(4, 10), 8);
  assert.equal(getNextOpenPositionCount(8, 10), 10);
  assert.equal(getNextOpenPositionCount(10, 10), 10);
});

test("live summary combines fresh P&L, R, and persisted open-trade excursions", () => {
  const summary = summarizeLiveTrades(
    [
      {
        _id: "open",
        tradeStatus: "live",
        tradeDirection: "long",
        entryPrice: 100,
        initialStoplossPrice: 90,
        excursions: { maxFavorablePrice: 125, maxAdversePrice: 95 },
      },
    ],
    {
      open: {
        pnl: 25,
        r: 0.5,
        currentPrice: 110,
        excursion: { maxFavorablePrice: 125, maxAdversePrice: 95 },
      },
    },
  );

  assert.equal(summary.totalUnrealizedPnl, 25);
  assert.equal(summary.averageUnrealizedR, 0.5);
  assert.equal(summary.averageMfeR, 2.5);
  assert.equal(summary.averageMaeR, -0.5);
});

test("key insights require two patterns with at least five trades each", () => {
  const trades = [
    ...Array.from({ length: 5 }, () => ({
      tradeStatus: "closed",
      symbol: "EURUSD",
      session: "london",
      tradeDirection: "buy",
      tradeResult: "win",
      pnl: 10,
    })),
    ...Array.from({ length: 5 }, () => ({
      tradeStatus: "closed",
      symbol: "BTCUSDT",
      session: "new york",
      tradeDirection: "short",
      tradeResult: "loss",
      pnl: -10,
    })),
  ];

  const insights = buildKeyInsights(trades);
  assert.equal(insights.weakest.total, 5);
  assert.equal(insights.weakest.pair, "BTCUSDT");
  assert.equal(insights.strongest.total, 5);
  assert.equal(insights.strongest.pair, "EURUSD");
  assert.deepEqual(buildKeyInsights(trades.slice(0, 9)), {
    weakest: null,
    strongest: null,
  });
});

test("live price display distinguishes fresh, closed-market last, and unavailable quotes", () => {
  const now = 1_000_000;
  assert.deepEqual(
    resolveLivePriceDisplay(
      { available: true, marketState: "REGULAR", price: 50, asOf: now },
      50,
      now,
    ),
    { status: "fresh", price: 50, asOf: now },
  );
  assert.deepEqual(
    resolveLivePriceDisplay(
      {
        available: false,
        marketState: "CLOSED",
        lastPrice: 49,
        lastAsOf: now - 180_000,
      },
      null,
      now,
    ),
    { status: "market-closed", price: 49, asOf: now - 180_000 },
  );
  assert.deepEqual(
    resolveLivePriceDisplay({ available: false, reason: "provider-error" }, null, now),
    { status: "unavailable", price: null, asOf: null },
  );
});

test("excursion analytics averages closed-trade values and individual capture percentages", () => {
  const trades = [
    {
      tradeStatus: "closed",
      tradeDirection: "long",
      entryPrice: 100,
      initialStoplossPrice: 90,
      rr: 1,
      excursions: { maxFavorablePrice: 120, maxAdversePrice: 95 },
    },
    {
      tradeStatus: "exited",
      tradeDirection: "long",
      entryPrice: 100,
      initialStoplossPrice: 90,
      rr: 1,
      excursions: { mfeR: 4, maeR: -1 },
    },
    {
      tradeStatus: "closed",
      tradeDirection: "long",
      entryPrice: 100,
      initialStoplossPrice: 90,
      rr: 5,
      excursions: { mfeR: 0, maeR: 0 },
    },
    {
      tradeStatus: "closed",
      tradeDirection: "long",
      entryPrice: 100,
      initialStoplossPrice: 90,
      rr: 1,
      excursions: { mfeR: -2, maeR: 1 },
    },
    {
      tradeStatus: "live",
      tradeDirection: "long",
      entryPrice: 100,
      initialStoplossPrice: 90,
      rr: 10,
      excursions: { mfeR: 10, maeR: -5 },
    },
  ];

  assert.deepEqual(calculateTradeExcursionAnalytics(trades), {
    averageMfeR: 2,
    averageMaeR: -0.5,
    averageMfeCapturedPercent: 37.5,
    mfeSamples: 3,
    maeSamples: 3,
    capturedSamples: 2,
  });
});

test("excursion analytics reports unavailable values when no valid closed data exists", () => {
  assert.deepEqual(
    calculateTradeExcursionAnalytics([
      {
        tradeStatus: "closed",
        tradeDirection: "long",
        entryPrice: 100,
        initialStoplossPrice: 90,
        rr: null,
        excursions: { mfeR: 0, maeR: null },
      },
    ]),
    {
      averageMfeR: 0,
      averageMaeR: null,
      averageMfeCapturedPercent: null,
      mfeSamples: 1,
      maeSamples: 0,
      capturedSamples: 0,
    },
  );
});

test("legacy closed trades use valid persisted R values with their saved stoploss", () => {
  const analytics = calculateTradeExcursionAnalytics([
    {
      tradeStatus: "closed",
      tradeDirection: "long",
      entryPrice: 100,
      stoplossPrice: 90,
      rr: 1,
      excursions: { mfeR: 2, maeR: -0.5 },
    },
    {
      tradeStatus: "closed",
      tradeDirection: "long",
      entryPrice: 100,
      stoplossPrice: 90,
      rr: 2,
      excursions: { mfeR: 0, maeR: 0.25 },
    },
    {
      tradeStatus: "live",
      tradeDirection: "long",
      entryPrice: 100,
      stoplossPrice: 90,
      rr: 10,
      excursions: { mfeR: 10, maeR: -5 },
    },
    {
      tradeStatus: "closed",
      tradeDirection: "long",
      entryPrice: 100,
      stoplossPrice: 90,
      rr: 1,
      excursions: { mfeR: "invalid", maeR: null },
    },
  ]);

  assert.deepEqual(analytics, {
    averageMfeR: 1,
    averageMaeR: -0.5,
    averageMfeCapturedPercent: 50,
    mfeSamples: 2,
    maeSamples: 1,
    capturedSamples: 1,
  });
});

test("dashboard analytics uses historical candle metrics for eligible closed trades only", () => {
  const trades = [
    {
      _id: "closed",
      tradeStatus: "exited",
      tradeDirection: "long",
      entryPrice: 100,
      stoplossPrice: 90,
      rr: 1,
    },
    {
      _id: "open",
      tradeStatus: "live",
      tradeDirection: "long",
      entryPrice: 100,
      stoplossPrice: 90,
      rr: 5,
    },
  ];

  assert.deepEqual(
    calculateTradeExcursionAnalytics(trades, {
      closed: {
        maxFavorablePrice: 120,
        maxAdversePrice: 95,
        mfeR: 2,
        maeR: -0.5,
      },
      open: {
        maxFavorablePrice: 200,
        maxAdversePrice: 50,
        mfeR: 10,
        maeR: -5,
      },
    }),
    {
      averageMfeR: 2,
      averageMaeR: -0.5,
      averageMfeCapturedPercent: 50,
      mfeSamples: 1,
      maeSamples: 1,
      capturedSamples: 1,
    },
  );
});
