import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateExcursionRValues,
  calculateHistoricalExcursionMetrics,
  calculateUnrealizedMetrics,
  getYahooStockProviderSymbol,
  getInstrumentKey,
  parseYahooMarketQuote,
  getYahooUsdForexSymbol,
  parseBinanceKlinesQuote,
  parseYahooStockQuote,
  parseYahooUsdForexQuote,
  shouldFallbackToBinanceCommodityQuote,
} from "./unrealizedMetrics.js";
import { getBinanceProviderSymbol } from "./instrumentSymbols.js";
import { buildExcursionHistoricalWindow } from "./excursionWindow.js";

const freshQuote = (overrides = {}) => ({
  available: true,
  price: 110,
  currency: "USD",
  quoteToUsd: 1,
  asOf: 1_000_000,
  maxAgeSeconds: 300,
  ...overrides,
});

const openTrade = (overrides = {}) => ({
  tradeStatus: "live",
  marketType: "stocks",
  symbol: "ABC",
  tradeDirection: "long",
  entryPrice: 100,
  stoplossPrice: 90,
  riskAmount: 100,
  ...overrides,
});

test("supports legacy and new open trades, long and short positions", () => {
  const legacy = calculateUnrealizedMetrics(openTrade(), freshQuote(), 1_000_000);
  const openedWithOriginalRisk = calculateUnrealizedMetrics(
    openTrade({
      tradeDirection: "short",
      initialRiskAmount: 50,
      initialStoplossPrice: 110,
      stoplossPrice: 100,
    }),
    freshQuote({ price: 90 }),
    1_000_000,
  );

  assert.deepEqual(
    { pnl: legacy.pnl, r: legacy.r },
    { pnl: 100, r: 1 },
  );
  assert.deepEqual(
    { pnl: openedWithOriginalRisk.pnl, r: openedWithOriginalRisk.r },
    { pnl: 50, r: 1 },
  );
});

test("partial exits reduce remaining quantity and realized P&L is excluded", () => {
  const result = calculateUnrealizedMetrics(
    openTrade({
      exitedPrice: [{ price: 105, volume: 25 }],
      pnl: 80,
      commission: 4,
      slippage: 2,
    }),
    freshQuote(),
    1_000_000,
  );

  assert.equal(result.pnl, 70.5);
  assert.equal(result.r, 0.7);
});

test("initial risk and size remain based on opening values after stop moves", () => {
  const result = calculateUnrealizedMetrics(
    openTrade({
      initialRiskAmount: 200,
      initialStoplossPrice: 80,
      stoplossPrice: 100,
    }),
    freshQuote({ price: 110 }),
    1_000_000,
  );

  assert.equal(result.pnl, 100);
  assert.equal(result.r, 0.5);
});

test("short, forex conversion, and supported crypto quotes calculate in USD", () => {
  const short = calculateUnrealizedMetrics(
    openTrade({ tradeDirection: "short" }),
    freshQuote({ price: 90 }),
    1_000_000,
  );
  const converted = calculateUnrealizedMetrics(
    openTrade({ entryPrice: 100, stoplossPrice: 90 }),
    freshQuote({ price: 105, quoteToUsd: 0.5 }),
    1_000_000,
  );

  assert.equal(short.pnl, 100);
  assert.equal(converted.pnl, 50);
});

test("EUR/USD maps to Yahoo EURUSD=X and calculates the supplied open long trade", () => {
  const instrument = { marketType: "Forex", symbol: "EUR/USD" };
  const now = 1_000_000;
  const yahooSymbol = getYahooUsdForexSymbol(instrument);
  const quote = parseYahooUsdForexQuote(
    instrument,
    [{ time: now / 1000, close: 1.0989010334 }],
    now,
  );
  const trade = {
    ...openTrade(),
    ...instrument,
    tradeStatus: "live",
    tradeDirection: "long",
    entryPrice: 1.09792,
    stoplossPrice: 1.09736,
    initialStoplossPrice: 1.09736,
    riskAmount: 50,
    initialRiskAmount: 50,
  };
  const metric = calculateUnrealizedMetrics(trade, quote, now);

  assert.equal(yahooSymbol, "EURUSD=X");
  assert.equal(getInstrumentKey(instrument), getInstrumentKey(quote));
  assert.equal(quote.available, true);
  assert.equal(quote.quoteToUsd, 1);
  assert.equal(metric.pnl, 87.59);
  assert.equal(metric.r, 1.75);
  assert.equal(
    getYahooUsdForexSymbol({ marketType: "forex", symbol: "EURUSD" }),
    "EURUSD=X",
  );
});

test("Yahoo stock quotes calculate unrealized P&L and R with USD sizing", () => {
  const now = 1_000_000_000_000;
  const instrument = {
    marketType: "stocks",
    symbol: "NVDA",
    canonicalSymbol: "NVDA",
    providerSymbol: "NVDA",
    dataProvider: "yahoo",
  };
  const quote = parseYahooStockQuote(
    instrument,
    {
      available: true,
      price: 110,
      currency: "USD",
      asOf: now,
      providerSymbol: "NVDA",
    },
    now,
  );
  const metric = calculateUnrealizedMetrics(
    {
      ...openTrade(),
      ...instrument,
      entryPrice: 100,
      stoplossPrice: 90,
      initialStoplossPrice: 90,
      initialRiskAmount: 100,
      riskAmount: 100,
    },
    quote,
    now,
  );

  assert.equal(getYahooStockProviderSymbol(instrument), "NVDA");
  assert.equal(quote.available, true);
  assert.equal(quote.quoteToUsd, 1);
  assert.equal(metric.pnl, 100);
  assert.equal(metric.r, 1);
});

test("Yahoo stock quote fallback rejects mismatched, non-USD, unavailable, and stale quotes", () => {
  const now = 1_000_000_000_000;
  const instrument = {
    marketType: "stocks",
    symbol: "NVDA",
    canonicalSymbol: "NVDA",
    providerSymbol: "NVDA",
    dataProvider: "yahoo",
  };
  const baseQuote = {
    available: true,
    price: 110,
    currency: "USD",
    asOf: now,
    providerSymbol: "NVDA",
  };

  assert.equal(
    parseYahooStockQuote(instrument, { ...baseQuote, providerSymbol: "AAPL" }, now).reason,
    "unsupported",
  );
  assert.equal(
    parseYahooStockQuote(instrument, { ...baseQuote, currency: "CAD" }, now).reason,
    "currency-unavailable",
  );
  assert.equal(
    parseYahooStockQuote(instrument, { available: false, reason: "stale-or-unavailable" }, now).available,
    false,
  );
  assert.equal(
    parseYahooStockQuote(instrument, { ...baseQuote, asOf: now - 180_000 }, now).reason,
    "stale-or-unavailable",
  );
});

test("Yahoo futures quotes apply contract point values through the existing USD factor", () => {
  const now = 1_000_000_000_000;
  const instrument = {
    marketType: "futures",
    symbol: "ES",
    canonicalSymbol: "ES",
    providerSymbol: "ES=F",
    dataProvider: "yahoo",
  };
  const quote = parseYahooMarketQuote(
    instrument,
    {
      available: true,
      price: 5010,
      currency: "USD",
      asOf: now,
      providerSymbol: "ES=F",
    },
    1,
    now,
  );
  const metrics = calculateUnrealizedMetrics(
    {
      ...openTrade(),
      ...instrument,
      entryPrice: 5000,
      stoplossPrice: 4980,
      initialStoplossPrice: 4980,
      initialRiskAmount: 100,
      riskAmount: 100,
    },
    quote,
    now,
  );

  assert.equal(quote.quoteToUsd, 50);
  assert.equal(metrics.pnl, 50);
  assert.equal(metrics.r, 0.5);
});

test("fresh XAUUSD Binance quote calculates open-trade Unrealized P&L and R", () => {
  const now = 1_000_000_000_000;
  const instrument = {
    marketType: "commodities",
    symbol: "XAUUSD",
    canonicalSymbol: "XAUUSD",
    providerSymbol: "XAUTUSDT",
    dataProvider: "binance",
  };
  const parsedQuote = parseBinanceKlinesQuote(
    instrument,
    "XAUTUSDT",
    [[now - 60_000, "3709", "3711", "3708", "3710", "1", now]],
    now,
  );
  const quote = { ...parsedQuote, quoteToUsd: 1 };
  const metric = calculateUnrealizedMetrics(
    {
      ...openTrade(),
      ...instrument,
      entryPrice: 3700,
      stoplossPrice: 3690,
      initialStoplossPrice: 3690,
      riskAmount: 100,
      initialRiskAmount: 100,
    },
    quote,
    now,
  );

  assert.equal(quote.available, true);
  assert.equal(metric.pnl, 100);
  assert.equal(metric.r, 1);
});

test("unsupported XAUUSD API quote uses its mapped Binance fallback only", () => {
  const instrument = {
    marketType: "commodities",
    symbol: "XAUUSD",
    canonicalSymbol: "XAUUSD",
    providerSymbol: "XAUTUSDT",
    dataProvider: "binance",
  };
  assert.equal(
    shouldFallbackToBinanceCommodityQuote(instrument, {
      marketType: "commodities",
      symbol: "XAUUSD",
      available: false,
      reason: "unsupported",
    }),
    true,
  );
  assert.equal(
    shouldFallbackToBinanceCommodityQuote(instrument, {
      marketType: "commodities",
      symbol: "XAUUSD",
      available: false,
      reason: "stale",
    }),
    false,
  );
  assert.equal(
    shouldFallbackToBinanceCommodityQuote(
      { marketType: "forex", symbol: "EUR/USD" },
      { available: false, reason: "unsupported" },
    ),
    false,
  );
});

test("actual XAUUSD API quote shape updates metrics for the matching open trade", () => {
  const now = 1_000_000_000_000;
  const trade = {
    ...openTrade(),
    marketType: "commodities",
    symbol: "XAUUSD",
    tradeStatus: "live",
    tradeDirection: "long",
    entryPrice: 3650,
    stoplossPrice: 3640,
    initialStoplossPrice: 3640,
    initialRiskAmount: 100,
    riskAmount: 100,
  };
  const apiQuote = {
    available: true,
    price: 3657.16,
    currency: "USDT",
    asOf: now - 31_000,
    maxAgeSeconds: 120,
    marketType: "commodities",
    symbol: "XAUUSD",
    quoteToUsd: 0.99862,
  };
  const matchingQuote = {
    [getInstrumentKey(apiQuote)]: apiQuote,
  }[getInstrumentKey(trade)];
  const metrics = calculateUnrealizedMetrics(trade, matchingQuote, now);

  assert.equal(matchingQuote, apiQuote);
  assert.equal(metrics.unavailable, false);
  assert.equal(metrics.pnl, 71.6);
  assert.equal(metrics.r, 0.72);
});

test("Yahoo mapped market quote parsing rejects stale and mismatched provider data", () => {
  const now = 1_000_000_000_000;
  const instrument = {
    marketType: "indices",
    symbol: "US30",
    canonicalSymbol: "US30",
    providerSymbol: "^DJI",
    dataProvider: "yahoo",
  };
  const baseQuote = {
    available: true,
    price: 44000,
    currency: "USD",
    asOf: now,
    providerSymbol: "^DJI",
  };

  assert.equal(
    parseYahooMarketQuote(instrument, baseQuote, 1, now).available,
    true,
  );
  assert.equal(
    parseYahooMarketQuote(
      instrument,
      { ...baseQuote, providerSymbol: "^GSPC" },
      1,
      now,
    ).reason,
    "unsupported",
  );
  assert.equal(
    parseYahooMarketQuote(
      instrument,
      { ...baseQuote, asOf: now - 180_000 },
      1,
      now,
    ).reason,
    "stale-or-unavailable",
  );
});

test("all SOL display and provider forms resolve to validated fresh Binance quotes", () => {
  const now = 1_000_000_000_000;
  const cases = [
    { symbol: "SOLUSD", providerSymbol: "SOLUSD" },
    { symbol: "SOL/USD", providerSymbol: "SOLUSD" },
    { symbol: "SOLUSDT", providerSymbol: "SOLUSDT" },
    { symbol: "SOL/USDT", providerSymbol: "SOLUSDT" },
  ];

  cases.forEach(({ symbol, providerSymbol }) => {
    const instrument = { marketType: "crypto", symbol };
    const resolved = getBinanceProviderSymbol(instrument);
    const quote = parseBinanceKlinesQuote(
      instrument,
      resolved,
      [[now - 60_000, "70", "72", "69", "71", "100", now]],
      now,
    );
    assert.equal(resolved, providerSymbol);
    assert.equal(quote.available, true);
    assert.equal(quote.price, 71);
    assert.equal(quote.currency, providerSymbol.endsWith("USDT") ? "USDT" : "USD");
  });

  test("historical excursion candles are clipped to complete in-trade bars", () => {
    const entryTime = Date.parse("2025-01-02T10:00:00Z");
    const exitTime = Date.parse("2025-01-02T10:20:00Z");
    const result = calculateHistoricalExcursionMetrics(
      {
        tradeStatus: "exited",
        tradeDirection: "buy",
        marketType: "stocks",
        entryPrice: 100,
        entryTime,
        exitTime,
      },
      [
        { time: (entryTime - 60_000) / 1000, low: 1, high: 200 },
        { time: entryTime / 1000, low: 99, high: 101 },
        { time: (entryTime + 300_000) / 1000, low: 98, high: 103 },
        { time: (entryTime + 600_000) / 1000, low: 97, high: 105 },
        { time: (entryTime + 900_000) / 1000, low: 96, high: 104 },
        { time: exitTime / 1000, low: 1, high: 300 },
      ],
      300,
    );

    assert.equal(result.maxFavorablePrice, 105);
    assert.equal(result.maxAdversePrice, 96);
    assert.equal(result.asOf.getTime(), exitTime);
    assert.equal(
      calculateHistoricalExcursionMetrics(
        { entryPrice: 100, entryTime, exitTime, tradeDirection: "buy" },
        [{ time: (exitTime / 1000), low: 1, high: 300 }],
        300,
      ),
      null,
    );
  });

  test("price-distance R uses the original stop for open and closed stored excursions", () => {
    const cryptoTrade = {
      marketType: "crypto",
      tradeDirection: "long",
      entryPrice: 58482.27,
      initialStoplossPrice: 58422.63,
      stoplossPrice: 58482.27,
      positionSize: null,
      initialRiskAmount: 25,
    };
    const excursion = {
      mfePoints: 172.53,
      maePoints: 245.27,
    };

    for (const tradeStatus of ["live", "exited"]) {
      const values = calculateExcursionRValues(
        { ...cryptoTrade, tradeStatus },
        excursion,
      );
      assert.equal(values.mfeR, 2.8929);
      assert.equal(values.maeR, -4.1125);
      assert.equal(values.mfeR.toFixed(2), "2.89");
      assert.equal(values.maeR.toFixed(2), "-4.11");
    }
  });

  test("price-distance R supports both directions and all six market types", () => {
    const marketTypes = [
      "Forex",
      "Crypto",
      "Stocks",
      "Commodities",
      "Indices",
      "Futures",
    ];
    for (const marketType of marketTypes) {
      const isForex = marketType === "Forex";
      const entry = isForex ? 1.1 : 100;
      const stop = isForex ? 1.09 : 90;
      const favorable = isForex ? 1.102 : 102;
      const adverse = isForex ? 1.095 : 95;
      const values = calculateExcursionRValues(
        {
          marketType,
          symbol: isForex ? "EUR/USD" : "TEST",
          tradeDirection: "buy",
          entryPrice: entry,
          initialStoplossPrice: stop,
          positionSize: null,
        },
        { maxFavorablePrice: favorable, maxAdversePrice: adverse },
      );
      assert.equal(values.mfeR, 0.2, marketType);
      assert.equal(values.maeR, -0.5, marketType);

      const shortValues = calculateExcursionRValues(
        {
          marketType,
          symbol: isForex ? "EUR/USD" : "TEST",
          tradeDirection: "sell",
          entryPrice: entry,
          initialStoplossPrice: isForex ? 1.11 : 110,
          positionSize: null,
        },
        {
          maxFavorablePrice: isForex ? 1.098 : 98,
          maxAdversePrice: isForex ? 1.105 : 105,
        },
      );
      assert.equal(shortValues.mfeR, 0.2, `${marketType} short MFE`);
      assert.equal(shortValues.maeR, -0.5, `${marketType} short MAE`);
    }
  });

  test("historical price-distance R does not require size or currency conversion", () => {
    const entryTime = Date.parse("2025-01-02T10:00:00Z");
    const exitTime = Date.parse("2025-01-02T10:05:00Z");
    const result = calculateHistoricalExcursionMetrics(
      {
        marketType: "crypto",
        tradeStatus: "exited",
        tradeDirection: "buy",
        entryPrice: 100,
        initialStoplossPrice: 90,
        positionSize: null,
        entryTime,
        exitTime,
      },
      [{ time: entryTime / 1000, low: 95, high: 102 }],
      60,
    );
    assert.equal(result.mfeR, 0.2);
    assert.equal(result.maeR, -0.5);
  });

  test("legacy stoploss calculates long, short, Forex, and non-Forex excursion R", () => {
    const longForex = calculateExcursionRValues(
      {
        marketType: "Forex",
        symbol: "EUR/USD",
        tradeDirection: "buy",
        entryPrice: 1.1,
        stoplossPrice: 1.09,
      },
      { maxFavorablePrice: 1.102, maxAdversePrice: 1.1 },
    );
    assert.deepEqual(longForex, { mfeR: 0.2, maeR: 0 });

    const shortForex = calculateExcursionRValues(
      {
        marketType: "Forex",
        symbol: "EUR/USD",
        tradeDirection: "sell",
        entryPrice: 1.1,
        stoplossPrice: 1.11,
      },
      { maxFavorablePrice: 1.098, maxAdversePrice: 1.1 },
    );
    assert.deepEqual(shortForex, { mfeR: 0.2, maeR: 0 });

    const stocks = calculateExcursionRValues(
      {
        marketType: "Stocks",
        tradeDirection: "long",
        entryPrice: 100,
        stoplossPrice: 90,
      },
      { maxFavorablePrice: 102, maxAdversePrice: 100 },
    );
    assert.deepEqual(stocks, { mfeR: 0.2, maeR: 0 });
  });

  test("historical candle excursions use legacy stoploss and reject incomplete or post-exit bars", () => {
    const entryTime = Date.parse("2025-01-02T10:00:00Z");
    const exitTime = Date.parse("2025-01-02T10:05:00Z");
    const result = calculateHistoricalExcursionMetrics(
      {
        marketType: "Forex",
        symbol: "EUR/USD",
        tradeDirection: "long",
        entryPrice: 1.1,
        stoplossPrice: 1.09,
        entryTime,
        exitTime,
      },
      [
        { time: entryTime / 1000, low: 1.1, high: 1.102 },
        { time: (entryTime + 4 * 60_000) / 1000, low: 1.1, high: 1.101 },
        { time: exitTime / 1000, low: 1.08, high: 1.2 },
      ],
      60,
    );

    assert.equal(result.mfeR, 0.2);
    assert.equal(result.maeR, 0);
  });

  test("invalid or missing original stops keep excursion R unavailable", () => {
    for (const initialStoplossPrice of [null, 100, 105]) {
      const values = calculateExcursionRValues(
        {
          tradeDirection: "buy",
          entryPrice: 100,
          initialStoplossPrice,
        },
        { maxFavorablePrice: 110, maxAdversePrice: 95, mfeR: 1, maeR: -0.5 },
      );
      assert.equal(values.mfeR, null);
      assert.equal(values.maeR, null);
    }
  });

  test("strict historical request windows end at the actual exit timestamp", () => {
    const entryTime = Date.parse("2025-01-02T10:00:00Z");
    const exitTime = Date.parse("2025-01-02T10:20:00Z");
    assert.deepEqual(buildExcursionHistoricalWindow(entryTime, exitTime, 60), {
      windowStart: entryTime,
      windowEnd: exitTime,
      limit: 20,
    });
    assert.equal(buildExcursionHistoricalWindow(entryTime, entryTime, 60), null);
  });
});

test("legacy Binance candle quotes reject unsupported, missing, and stale prices", () => {
  const now = 1_000_000_000_000;
  const unsupported = parseBinanceKlinesQuote(
    { marketType: "crypto", symbol: "SOLUSD.P" },
    "SOLUSD",
    [[now - 60_000, "70", "72", "69", "71", "100", now]],
    now,
  );
  const missing = parseBinanceKlinesQuote(
    { marketType: "crypto", symbol: "SOLUSD" },
    "SOLUSD",
    [],
    now,
  );
  const stale = parseBinanceKlinesQuote(
    { marketType: "crypto", symbol: "SOLUSD" },
    "SOLUSD",
    [[now - 300_000, "70", "72", "69", "71", "100", now - 240_000]],
    now,
  );
  assert.equal(unsupported.available, false);
  assert.equal(missing.available, false);
  assert.equal(stale.reason, "stale-or-unavailable");
});

test("closed trades, unavailable or stale prices, and zero initial risk are safe", () => {
  const closed = calculateUnrealizedMetrics(
    openTrade({ tradeStatus: "exited" }),
    freshQuote(),
    1_000_000,
  );
  const missing = calculateUnrealizedMetrics(
    openTrade(),
    { available: false },
    1_000_000,
  );
  const stale = calculateUnrealizedMetrics(
    openTrade(),
    freshQuote({ asOf: 1 }),
    1_000_000,
  );
  const zeroRisk = calculateUnrealizedMetrics(
    openTrade({ initialRiskAmount: 0 }),
    freshQuote(),
    1_000_000,
  );

  assert.equal(closed.pnl, null);
  assert.equal(missing.pnl, null);
  assert.equal(stale.pnl, null);
  assert.equal(zeroRisk.pnl, 100);
  assert.equal(zeroRisk.r, null);
});

test("invalid exits and a fully exited open position are unavailable", () => {
  const excessiveExits = calculateUnrealizedMetrics(
    openTrade({ exitedPrice: [{ price: 101, volume: 101 }] }),
    freshQuote(),
    1_000_000,
  );
  const fullyExited = calculateUnrealizedMetrics(
    openTrade({ exitedPrice: [{ price: 101, volume: 100 }] }),
    freshQuote(),
    1_000_000,
  );

  assert.equal(excessiveExits.pnl, null);
  assert.equal(fullyExited.pnl, null);
});
