const test = require("node:test");
const assert = require("node:assert/strict");
const { calculateTradeExcursion } = require("../services/trade-excursion-service");

const now = Date.parse("2025-01-02T12:00:00Z");
const freshQuote = (price, asOf = now) => ({
  available: true,
  price,
  quoteToUsd: 1,
  asOf,
  maxAgeSeconds: 120,
});
const baseTrade = {
  marketType: "Stocks",
  symbol: "AAPL",
  tradeDirection: "buy",
  entryPrice: 100,
  stoplossPrice: 99,
  initialStoplossPrice: 90,
  initialRiskAmount: 100,
  riskType: "dollar",
  positionSize: 10,
  entryTime: new Date(now - 60_000),
  exitTime: null,
};

test("tracks monotonic BUY excursions, P&L, and original-risk R", () => {
  const first = calculateTradeExcursion(
    baseTrade,
    freshQuote(103),
    { maxFavorablePrice: null, maxAdversePrice: null },
    now,
  );
  assert.equal(first.maxFavorablePrice, 103);
  assert.equal(first.maxAdversePrice, 100);
  assert.equal(first.mfePoints, 3);
  assert.equal(first.maePoints, 0);
  assert.equal(first.mfePnl, 30);
  assert.equal(first.mfeR, 0.3);

  const next = calculateTradeExcursion(
    baseTrade,
    freshQuote(98, now + 1_000),
    first,
    now + 1_000,
  );
  assert.equal(next.maxFavorablePrice, 103);
  assert.equal(next.maxAdversePrice, 98);
  assert.equal(next.mfePnl, 30);
  assert.equal(next.maePnl, -20);
  assert.equal(next.maeR, -0.2);
});

test("legacy trades calculate excursion R from the immutable saved stoploss", () => {
  const legacyTrade = {
    ...baseTrade,
    stoplossPrice: 99,
    initialStoplossPrice: undefined,
  };
  const result = calculateTradeExcursion(
    legacyTrade,
    freshQuote(103),
    null,
    now,
  );

  assert.equal(result.mfeR, 3);
  assert.equal(result.maeR, 0);
});

test("tracks SELL excursions and breakeven prices", () => {
  const shortTrade = { ...baseTrade, tradeDirection: "sell" };
  const result = calculateTradeExcursion(
    shortTrade,
    freshQuote(97),
    null,
    now,
  );
  assert.equal(result.maxFavorablePrice, 97);
  assert.equal(result.maxAdversePrice, 100);
  assert.equal(result.mfePnl, 30);

  const breakeven = calculateTradeExcursion(
    baseTrade,
    freshQuote(100),
    null,
    now,
  );
  assert.equal(breakeven.mfePoints, 0);
  assert.equal(breakeven.maePoints, 0);
  assert.equal(breakeven.mfeR, 0);
  assert.equal(breakeven.maeR, 0);
});

test("captures complete candle highs and lows while excluding boundary-overlapping candles", () => {
  const entryTime = now - 10 * 60_000;
  const candleTrade = { ...baseTrade, entryTime: new Date(entryTime) };
  const result = calculateTradeExcursion(
    candleTrade,
    {
      ...freshQuote(103),
      candleIntervalSeconds: 60,
      candles: [
        { time: entryTime - 60_000, low: 1, high: 1000 },
        { time: entryTime - 30_000, low: 1, high: 1000 },
        { time: entryTime, low: 98, high: 102 },
        { time: entryTime + 5 * 60_000, low: 94, high: 105 },
        { time: now, low: 1, high: 1000 },
      ],
    },
    null,
    now,
  );

  assert.equal(result.maxFavorablePrice, 105);
  assert.equal(result.maxAdversePrice, 94);
  assert.equal(result.maeR, -0.6);
  assert.equal(result.candleAsOf.getTime(), entryTime + 6 * 60_000);
});

test("captures short-trade adverse candle highs and excludes candles crossing exit", () => {
  const entryTime = now - 10 * 60_000;
  const exitTime = now - 60_000;
  const result = calculateTradeExcursion(
    {
      ...baseTrade,
      tradeDirection: "short",
      initialStoplossPrice: 110,
      entryTime: new Date(entryTime),
      exitTime: new Date(exitTime),
    },
    {
      ...freshQuote(98, exitTime),
      candleIntervalSeconds: 60,
      candles: [
        { time: entryTime, low: 95, high: 105 },
        { time: exitTime - 30_000, low: 1, high: 1000 },
        { time: exitTime, low: 1, high: 1000 },
      ],
    },
    null,
    exitTime,
  );

  assert.equal(result.maxFavorablePrice, 95);
  assert.equal(result.maxAdversePrice, 105);
  assert.equal(result.maeR, -0.5);
  assert.equal(result.candleAsOf.getTime(), entryTime + 60_000);
});

test("keeps candle extrema monotonic and processes only candles after its cursor", () => {
  const entryTime = now - 10 * 60_000;
  const trade = { ...baseTrade, entryTime: new Date(entryTime) };
  const first = calculateTradeExcursion(
    trade,
    {
      ...freshQuote(103),
      candleIntervalSeconds: 60,
      candles: [{ time: entryTime, low: 94, high: 105 }],
    },
    null,
    now,
  );
  const repeated = calculateTradeExcursion(
    trade,
    {
      ...freshQuote(101, now + 60_000),
      candleIntervalSeconds: 60,
      candles: [
        { time: entryTime, low: 1, high: 1000 },
        { time: first.candleAsOf.getTime(), low: 96, high: 104 },
      ],
    },
    first,
    now + 60_000,
  );

  assert.equal(repeated.maxFavorablePrice, 105);
  assert.equal(repeated.maxAdversePrice, 94);
  assert.equal(repeated.candleAsOf.getTime(), first.candleAsOf.getTime() + 60_000);
});

test("uses market-specific Forex pips and supports Futures point values", () => {
  const forex = calculateTradeExcursion(
    {
      ...baseTrade,
      marketType: "Forex",
      symbol: "EUR/USD",
      entryPrice: 1.1,
      initialStoplossPrice: 1.09,
      positionSize: 1000,
    },
    freshQuote(1.101),
    null,
    now,
  );
  assert.equal(forex.unit, "pips");
  assert.equal(forex.mfePips, 10);
  assert.equal(forex.mfePoints, null);

  const futures = calculateTradeExcursion(
    {
      ...baseTrade,
      marketType: "Futures",
      symbol: "NQ",
    },
    { ...freshQuote(101), quoteToUsd: 20 },
    null,
    now,
  );
  assert.equal(futures.unit, "points");
  assert.equal(futures.mfePnl, 200);
});

test("tracks price points across Crypto, Stocks, Commodities, Indices, and Futures", () => {
  for (const marketType of [
    "Crypto",
    "Stocks",
    "Commodities",
    "Indices",
    "Futures",
  ]) {
    const result = calculateTradeExcursion(
      { ...baseTrade, marketType },
      freshQuote(102),
      null,
      now,
    );
    assert.equal(result.unit, "points", marketType);
    assert.equal(result.mfePoints, 2, marketType);
    assert.equal(result.mfePnl, 20, marketType);
  }
});

test("calculates R from original price distance without size or conversion", () => {
  for (const marketType of [
    "Forex",
    "Crypto",
    "Stocks",
    "Commodities",
    "Indices",
    "Futures",
  ]) {
    const isForex = marketType === "Forex";
    const entryPrice = isForex ? 1.1 : 100;
    const result = calculateTradeExcursion(
      {
        ...baseTrade,
        marketType,
        symbol: isForex ? "EUR/USD" : "TEST",
        entryPrice,
        initialStoplossPrice: isForex ? 1.09 : 90,
        positionSize: null,
        initialRiskAmount: 0,
      },
      { ...freshQuote(isForex ? 1.102 : 102), quoteToUsd: null },
      null,
      now,
    );
    assert.equal(result.mfeR, 0.2, marketType);

    const shortEntry = isForex ? 1.1 : 100;
    const short = calculateTradeExcursion(
      {
        ...baseTrade,
        marketType,
        symbol: isForex ? "EUR/USD" : "TEST",
        tradeDirection: "sell",
        entryPrice: shortEntry,
        initialStoplossPrice: isForex ? 1.11 : 110,
        positionSize: null,
        initialRiskAmount: 0,
      },
      {
        ...freshQuote(isForex ? 1.105 : 105),
        quoteToUsd: null,
      },
      null,
      now,
    );
    assert.equal(short.maeR, -0.5, `${marketType} short MAE`);
  }

  const short = calculateTradeExcursion(
    {
      ...baseTrade,
      tradeDirection: "sell",
      initialStoplossPrice: 110,
      positionSize: null,
      initialRiskAmount: 0,
    },
    { ...freshQuote(115), quoteToUsd: null },
    null,
    now,
  );
  assert.equal(short.mfeR, 0);
  assert.equal(short.maeR, -1.5);
});

test("invalid or missing original stops never produce R", () => {
  for (const initialStoplossPrice of [null, 100, 105]) {
    const result = calculateTradeExcursion(
      { ...baseTrade, initialStoplossPrice, stoplossPrice: undefined },
      freshQuote(110),
      null,
      now,
    );
    assert.equal(result.mfeR, null);
    assert.equal(result.maeR, null);
  }
});

test("recalculates legacy stored R from saved extrema on the next quote", () => {
  const result = calculateTradeExcursion(
    {
      ...baseTrade,
      exitedPrice: [{ price: 102, volume: 50 }],
    },
    freshQuote(102, now + 1_000),
    {
      maxFavorablePrice: 103,
      maxAdversePrice: 98,
      mfePnl: 30,
      maePnl: -20,
      mfeR: null,
      maeR: null,
    },
    now + 1_000,
  );
  assert.equal(result.maxFavorablePrice, 103);
  assert.equal(result.maxAdversePrice, 98);
  assert.equal(result.mfeR, 0.3);
  assert.equal(result.maeR, -0.2);
});

test("reduces excursion P&L for partial exits and does not use a moved stop", () => {
  const partialTrade = {
    ...baseTrade,
    stoplossPrice: 100,
    exitedPrice: [{ price: 102, volume: 50 }],
  };
  const result = calculateTradeExcursion(
    partialTrade,
    freshQuote(103),
    null,
    now,
  );
  assert.equal(result.mfePnl, 15);
  assert.equal(result.mfeR, 0.3);
});

test("derives lots sizing and R from the original stop", () => {
  const result = calculateTradeExcursion(
    {
      ...baseTrade,
      riskType: "lots",
      initialRiskAmount: 100,
      positionSize: null,
      initialStoplossPrice: 90,
      stoplossPrice: 99,
    },
    freshQuote(103),
    null,
    now,
  );
  assert.equal(result.mfePnl, 30);
  assert.equal(result.mfeR, 0.3);
});

test("calculates price-distance R when cash excursions lack sizing or conversion", () => {
  const noRisk = calculateTradeExcursion(
    { ...baseTrade, initialRiskAmount: 0, positionSize: null },
    { ...freshQuote(103), quoteToUsd: null },
    null,
    now,
  );
  assert.equal(noRisk.mfePoints, 3);
  assert.equal(noRisk.mfePnl, null);
  assert.equal(noRisk.mfeR, 0.3);

  const noRiskAmount = calculateTradeExcursion(
    { ...baseTrade, initialRiskAmount: 0 },
    freshQuote(103),
    null,
    now,
  );
  assert.equal(noRiskAmount.mfeR, 0.3);
});

test("rejects missing, stale, future, and post-exit quotes", () => {
  assert.equal(
    calculateTradeExcursion(baseTrade, { ...freshQuote(103), available: false }, null, now),
    null,
  );
  assert.equal(
    calculateTradeExcursion(baseTrade, freshQuote(103, now - 121_000), null, now),
    null,
  );
  assert.equal(
    calculateTradeExcursion(baseTrade, freshQuote(103, now + 61_000), null, now),
    null,
  );
  assert.equal(
    calculateTradeExcursion(
      { ...baseTrade, exitTime: new Date(now - 1_000) },
      freshQuote(103),
      null,
      now,
    ),
    null,
  );
});

