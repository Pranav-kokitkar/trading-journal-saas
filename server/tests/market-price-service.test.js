const assert = require("node:assert/strict");
const test = require("node:test");
const { createMarketPriceService, normalizeInstrument } = require("../services/market-price-service");

const now = 1_000_000;

const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

const yahooResponse = ({
  symbolCurrency = "USD",
  time = now / 1000,
  price = 1.1,
  marketState,
  regularMarketTime,
  regularMarketPrice,
} = {}) => ({
  chart: {
    result: [
      {
        timestamp: [time],
        indicators: { quote: [{ close: [price] }] },
        meta: {
          currency: symbolCurrency,
          marketState,
          regularMarketTime,
          regularMarketPrice,
        },
      },
    ],
  },
});

const yahooInstrument = (marketType, symbol, providerSymbol) => ({
  marketType,
  symbol,
  canonicalSymbol: symbol,
  providerSymbol,
  dataProvider: "yahoo",
});

test("normalizes crypto and forex aliases to explicit provider symbols", () => {
  for (const [symbol, providerSymbol] of [
    ["SOLUSD", "SOLUSD"],
    ["SOL/USD", "SOLUSD"],
    ["SOLUSDT", "SOLUSDT"],
    ["SOL/USDT", "SOLUSDT"],
  ]) {
    assert.equal(
      normalizeInstrument({ marketType: "crypto", symbol }).providerSymbol,
      providerSymbol,
    );
  }
  assert.equal(normalizeInstrument({ marketType: "forex", symbol: "EURUSD" }).providerSymbol, "EURUSD=X");
  assert.equal(normalizeInstrument({ marketType: "forex", symbol: "EUR/USD" }).providerSymbol, "EURUSD=X");
  assert.equal(normalizeInstrument({ marketType: "stocks", symbol: "BRK-B" }).providerSymbol, "BRK-B");
  assert.equal(
    normalizeInstrument({
      marketType: "stocks",
      symbol: "AAPL",
      canonicalSymbol: "AAPL",
      providerSymbol: "AAPL",
      dataProvider: "yahoo",
    }).providerSymbol,
    "AAPL",
  );
  assert.equal(
    normalizeInstrument({
      marketType: "stocks",
      symbol: "AAPL",
      canonicalSymbol: "AAPL",
      providerSymbol: "MSFT",
      dataProvider: "yahoo",
    }),
    null,
  );
  for (const [marketType, symbol, providerSymbol] of [
    ["commodities", "XAGUSD", "SI=F"],
    ["commodities", "USOIL", "CL=F"],
    ["commodities", "UKOIL", "BZ=F"],
    ["commodities", "NATGAS", "NG=F"],
    ["indices", "US30", "^DJI"],
    ["indices", "US100", "^NDX"],
    ["indices", "US500", "^GSPC"],
    ["indices", "GER40", "^GDAXI"],
    ["indices", "UK100", "^FTSE"],
    ["futures", "NQ", "NQ=F"],
    ["futures", "ES", "ES=F"],
    ["futures", "MNQ", "MNQ=F"],
    ["futures", "MES", "MES=F"],
  ]) {
    assert.equal(
      normalizeInstrument(yahooInstrument(marketType, symbol, providerSymbol))
        .providerSymbol,
      providerSymbol,
    );
  }
  assert.equal(
    normalizeInstrument(yahooInstrument("futures", "ESH26", "ES=F")),
    null,
  );
  assert.equal(
    normalizeInstrument({
      marketType: "commodities",
      symbol: "XAUUSD",
      canonicalSymbol: "XAUUSD",
      providerSymbol: "XAUTUSDT",
      dataProvider: "binance",
    }).providerSymbol,
    "XAUTUSDT",
  );
  assert.equal(
    normalizeInstrument({
      marketType: "commodities",
      symbol: "XAUUSD",
      canonicalSymbol: "XAUUSD",
      providerSymbol: "GC=F",
      dataProvider: "yahoo",
    }).providerSymbol,
    "XAUTUSDT",
  );
  assert.equal(normalizeInstrument({ marketType: "crypto", symbol: "BTCUSDT.P" }), null);
  assert.equal(
    normalizeInstrument({
      marketType: "crypto",
      symbol: "SOL/USD",
      canonicalSymbol: "SOLUSD",
      providerSymbol: "SOLUSD",
      dataProvider: "Binance",
    }).providerSymbol,
    "SOLUSD",
  );
  assert.equal(
    normalizeInstrument({
      marketType: "crypto",
      symbol: "SOL/USD",
      canonicalSymbol: "SOLUSD",
      providerSymbol: "SOLUSDT",
      dataProvider: "binance",
    }),
    null,
  );
  assert.equal(
    normalizeInstrument({
      marketType: "crypto",
      symbol: "SOL/USD",
      canonicalSymbol: "BTCUSD",
      providerSymbol: "BTCUSD",
      dataProvider: "binance",
    }),
    null,
  );
});

test("prices Yahoo commodities, indices, and continuous futures with mappings and point values", async () => {
  const requestedSymbols = [];
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async (url) => {
      const providerSymbol = decodeURIComponent(new URL(url).pathname.split("/").pop());
      requestedSymbols.push(providerSymbol);
      if (providerSymbol === "EURUSD=X") {
        return response(yahooResponse({ symbolCurrency: "USD", price: 1.1 }));
      }
      if (providerSymbol === "GBPUSD=X") {
        return response(yahooResponse({ symbolCurrency: "USD", price: 1.3 }));
      }
      const currency = providerSymbol === "^GDAXI"
        ? "EUR"
        : providerSymbol === "^FTSE"
          ? "GBP"
          : "USD";
      return response(yahooResponse({ symbolCurrency: currency, price: 100 }));
    },
  });
  const instruments = [
    yahooInstrument("commodities", "XAGUSD", "SI=F"),
    yahooInstrument("commodities", "USOIL", "CL=F"),
    yahooInstrument("commodities", "UKOIL", "BZ=F"),
    yahooInstrument("commodities", "NATGAS", "NG=F"),
    yahooInstrument("indices", "US30", "^DJI"),
    yahooInstrument("indices", "US100", "^NDX"),
    yahooInstrument("indices", "US500", "^GSPC"),
    yahooInstrument("indices", "GER40", "^GDAXI"),
    yahooInstrument("indices", "UK100", "^FTSE"),
    yahooInstrument("futures", "NQ", "NQ=F"),
    yahooInstrument("futures", "ES", "ES=F"),
    yahooInstrument("futures", "MNQ", "MNQ=F"),
    yahooInstrument("futures", "MES", "MES=F"),
  ];

  const quotes = await service.getPrices(instruments);

  assert.equal(quotes.every((quote) => quote.available), true);
  assert.equal(requestedSymbols.includes("ES=F"), true);
  assert.equal(requestedSymbols.includes("NQ=F"), true);
  assert.deepEqual(
    quotes.slice(-4).map((quote) => quote.quoteToUsd),
    [20, 50, 2, 5],
  );
  assert.equal(
    quotes.find((quote) => quote.symbol === "GER40").quoteToUsd,
    1.1,
  );
  assert.equal(
    quotes.find((quote) => quote.symbol === "UK100").quoteToUsd,
    1.3,
  );
});

test("prices XAUUSD with a fresh Binance Tether Gold quote and USD conversion", async () => {
  const requestedSymbols = [];
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async (url) => {
      if (String(url).includes("/ticker/24hr")) {
        const symbols = JSON.parse(new URL(url).searchParams.get("symbols"));
        requestedSymbols.push(...symbols);
        return response(
          symbols.map((symbol) => ({
            symbol,
            lastPrice: "3650",
            closeTime: now,
          })),
        );
      }
      requestedSymbols.push(decodeURIComponent(new URL(url).pathname.split("/").pop()));
      return response(yahooResponse({ symbolCurrency: "USD", price: 0.999 }));
    },
  });
  const [quote] = await service.getPrices([
    {
      marketType: "commodities",
      symbol: "XAUUSD",
      canonicalSymbol: "XAUUSD",
      providerSymbol: "XAUTUSDT",
      dataProvider: "binance",
    },
  ]);

  assert.deepEqual(requestedSymbols, ["XAUTUSDT", "USDT-USD"]);
  assert.deepEqual(
    {
      available: quote.available,
      price: quote.price,
      currency: quote.currency,
      quoteToUsd: quote.quoteToUsd,
    },
    { available: true, price: 3650, currency: "USDT", quoteToUsd: 0.999 },
  );
});

test("does not accept stale Binance XAUUSD price or mismatched provider symbol", async () => {
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async (url) => {
      const symbols = JSON.parse(new URL(url).searchParams.get("symbols"));
      return response(
        symbols.map((symbol) => ({
          symbol,
          lastPrice: "3650",
          closeTime: now - 180_000,
        })),
      );
    },
  });
  const [quote] = await service.getPrices([
    {
      marketType: "commodities",
      symbol: "XAUUSD",
      canonicalSymbol: "XAUUSD",
      providerSymbol: "XAUTUSDT",
      dataProvider: "binance",
    },
  ]);

  assert.equal(quote.available, false);
  assert.equal(quote.reason, "stale");
  assert.equal(
    normalizeInstrument({
      marketType: "commodities",
      symbol: "XAUUSD",
      canonicalSymbol: "XAUUSD",
      providerSymbol: "AAPL",
      dataProvider: "binance",
    }),
    null,
  );
});

test("returns unavailable for stale new-market Yahoo quotes", async () => {
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async () =>
      response(yahooResponse({ time: now / 1000 - 180, price: 100 })),
  });
  const [quote] = await service.getPrices([
    yahooInstrument("futures", "ES", "ES=F"),
  ]);
  assert.equal(quote.available, false);
  assert.equal(quote.reason, "stale-or-unavailable");
});

test("prices all four SOL aliases using validated Binance spot pairs", async () => {
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async (url) => {
      if (url.includes("/ticker/24hr")) {
        const symbols = JSON.parse(new URL(url).searchParams.get("symbols"));
        return response(
          symbols.map((symbol) => ({
            symbol,
            lastPrice: symbol.endsWith("USDT") ? "71.2" : "71",
            closeTime: now,
          })),
        );
      }
      return response(yahooResponse({ time: now / 1000, price: 0.999 }));
    },
  });
  const prices = await service.getPrices(
    ["SOLUSD", "SOL/USD", "SOLUSDT", "SOL/USDT"].map((symbol) => ({
      marketType: "crypto",
      symbol,
    })),
  );

  assert.deepEqual(
    prices.map((quote) => [quote.available, quote.symbol, quote.currency]),
    [
      [true, "SOLUSD", "USD"],
      [true, "SOL/USD", "USD"],
      [true, "SOLUSDT", "USDT"],
      [true, "SOL/USDT", "USDT"],
    ],
  );
});

test("returns a fresh Binance spot price in one request for a batch", async () => {
  let calls = 0;
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async () => {
      calls += 1;
      return response([{ symbol: "BTCUSD", lastPrice: "50000", closeTime: now }]);
    },
  });

  const prices = await service.getPrices([
    { marketType: "crypto", symbol: "BTCUSD" },
  ]);
  assert.equal(calls, 1);
  assert.deepEqual(
    { available: prices[0].available, price: prices[0].price, quoteToUsd: prices[0].quoteToUsd },
    { available: true, price: 50000, quoteToUsd: 1 },
  );
});

test("rejects stale Binance prices and provider rate-limit errors", async () => {
  const staleService = createMarketPriceService({
    now: () => now,
    fetchImpl: async () =>
      response([{ symbol: "BTCUSD", lastPrice: "50000", closeTime: now - 180_000 }]),
  });
  const limitedService = createMarketPriceService({
    now: () => now,
    fetchImpl: async () => response({}, 429),
  });

  assert.equal(
    (await staleService.getPrices([{ marketType: "crypto", symbol: "BTCUSD" }]))[0].available,
    false,
  );
  assert.equal(
    (await limitedService.getPrices([{ marketType: "crypto", symbol: "BTCUSD" }]))[0].available,
    false,
  );
});

test("isolates unsupported Binance symbols from valid symbols in the same batch", async () => {
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async (url) => {
      const symbols = JSON.parse(new URL(url).searchParams.get("symbols"));
      if (symbols.includes("INVALIDUSD")) return response({}, 400);
      return response(
        symbols.map((symbol) => ({
          symbol,
          lastPrice: "50000",
          closeTime: now,
        })),
      );
    },
  });
  const prices = await service.getPrices([
    { marketType: "crypto", symbol: "BTCUSD" },
    { marketType: "crypto", symbol: "INVALIDUSD" },
  ]);

  assert.equal(prices[0].available, true);
  assert.equal(prices[1].available, false);
});

test("prices Yahoo forex and converts non-USD quote currency", async () => {
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async (url) => {
      if (url.includes("EURJPY%3DX")) return response(yahooResponse({ symbolCurrency: "JPY", price: 160 }));
      if (url.includes("JPYUSD%3DX")) return response({ chart: { result: null } });
      if (url.includes("USDJPY%3DX")) return response(yahooResponse({ symbolCurrency: "JPY", price: 150 }));
      return response(yahooResponse());
    },
  });
  const prices = await service.getPrices([
    { marketType: "forex", symbol: "EURUSD" },
    { marketType: "forex", symbol: "EURJPY" },
  ]);

  assert.equal(prices[0].available, true);
  assert.equal(prices[0].quoteToUsd, 1);
  assert.equal(prices[1].available, true);
  assert.equal(prices[1].price, 160);
  assert.equal(prices[1].quoteToUsd, 1 / 150);
});

test("retrieves mapped excursion candles for all supported market types", async () => {
  const requested = [];
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async (url) => {
      const parsed = new URL(url);
      requested.push(parsed);
      if (parsed.pathname.endsWith("/klines")) {
        return response([
          [now - 60_000, "100", "103", "97", "101", "1"],
        ]);
      }
      return response({
        chart: {
          result: [
            {
              timestamp: [(now - 60_000) / 1000],
              indicators: {
                quote: [
                  {
                    open: [100],
                    high: [103],
                    low: [97],
                    close: [101],
                    volume: [1],
                  },
                ],
              },
              meta: { currency: "USD" },
            },
          ],
        },
      });
    },
  });
  const instruments = [
    { marketType: "forex", symbol: "EURUSD" },
    { marketType: "crypto", symbol: "BTCUSDT" },
    yahooInstrument("stocks", "NVDA", "NVDA"),
    yahooInstrument("commodities", "XAGUSD", "SI=F"),
    {
      marketType: "commodities",
      symbol: "XAUUSD",
      canonicalSymbol: "XAUUSD",
      providerSymbol: "XAUTUSDT",
      dataProvider: "binance",
    },
    yahooInstrument("indices", "US30", "^DJI"),
    yahooInstrument("futures", "NQ", "NQ=F"),
  ];
  const candles = await Promise.all(
    instruments.map((instrument) =>
      service.getExcursionCandles(instrument, now - 60 * 60_000, now),
    ),
  );
  const requestedSymbols = requested.map(
    (url) =>
      url.searchParams.get("symbol") ||
      decodeURIComponent(url.pathname.split("/").pop()),
  );

  assert.equal(candles.every((result) => result.available), true);
  assert.deepEqual(
    candles.map((result) => [result.provider, result.interval, result.candles[0].low, result.candles[0].high]),
    [
      ["yahoo", "1m", 97, 103],
      ["binance", "1m", 97, 103],
      ["yahoo", "1m", 97, 103],
      ["yahoo", "1m", 97, 103],
      ["binance", "1m", 97, 103],
      ["yahoo", "1m", 97, 103],
      ["yahoo", "1m", 97, 103],
    ],
  );
  assert.equal(requestedSymbols.includes("BTCUSDT"), true);
  assert.equal(requestedSymbols.includes("XAUTUSDT"), true);
  assert.equal(requestedSymbols.includes("EURUSD=X"), true);
  assert.equal(
    requested.find((url) => url.pathname.endsWith("/klines")).searchParams.get("interval"),
    "1m",
  );
});

test("prices selected Yahoo stock symbols using fresh USD quotes", async () => {
  const requestedUrls = [];
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async (url) => {
      requestedUrls.push(String(url));
      return response(yahooResponse({ symbolCurrency: "USD", time: now / 1000, price: 250 }));
    },
  });
  const [quote] = await service.getPrices([
    {
      marketType: "stocks",
      symbol: "NVDA",
      canonicalSymbol: "NVDA",
      providerSymbol: "NVDA",
      dataProvider: "yahoo",
    },
  ]);

  assert.equal(requestedUrls.length, 1);
  assert.match(requestedUrls[0], /\/NVDA\?/);
  assert.deepEqual(
    {
      available: quote.available,
      price: quote.price,
      currency: quote.currency,
      quoteToUsd: quote.quoteToUsd,
      symbol: quote.symbol,
    },
    {
      available: true,
      price: 250,
      currency: "USD",
      quoteToUsd: 1,
      symbol: "NVDA",
    },
  );
});

test("Yahoo stock quotes remain unavailable when missing or stale", async () => {
  const staleService = createMarketPriceService({
    now: () => now,
    fetchImpl: async () =>
      response(yahooResponse({ symbolCurrency: "USD", time: now / 1000 - 180, price: 250 })),
  });
  const missingService = createMarketPriceService({
    now: () => now,
    fetchImpl: async () => response({ chart: { result: null } }),
  });
  const instrument = { marketType: "stocks", symbol: "NVDA", providerSymbol: "NVDA" };

  const [stale] = await staleService.getPrices([instrument]);
  const [missing] = await missingService.getPrices([instrument]);

  assert.equal(stale.available, false);
  assert.equal(stale.reason, "stale-or-unavailable");
  assert.equal(missing.available, false);
  assert.equal(missing.reason, "stale-or-unavailable");
});

test("Yahoo market-closed quotes expose last price without marking it fresh", async () => {
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async () =>
      response(
        yahooResponse({
          symbolCurrency: "USD",
          time: now / 1000 - 180,
          price: 249,
          marketState: "CLOSED",
          regularMarketTime: now / 1000 - 180,
          regularMarketPrice: 250,
        }),
      ),
  });
  const [quote] = await service.getPrices([
    {
      marketType: "stocks",
      symbol: "NVDA",
      canonicalSymbol: "NVDA",
      providerSymbol: "NVDA",
      dataProvider: "yahoo",
    },
  ]);

  assert.equal(quote.available, false);
  assert.equal(quote.reason, "market-closed");
  assert.equal(quote.marketState, "CLOSED");
  assert.equal(quote.lastPrice, 250);
  assert.equal(quote.lastAsOf, now - 180_000);
  assert.equal(quote.price, undefined);
});

test("returns unavailable for stale Yahoo data and unsupported symbols", async () => {
  const service = createMarketPriceService({
    now: () => now,
    fetchImpl: async (url) => {
      if (url.includes("EURUSD%3DX")) {
        return response(yahooResponse({ time: 600, price: 1.1 }));
      }
      return response(yahooResponse());
    },
  });
  const prices = await service.getPrices([
    { marketType: "forex", symbol: "EURUSD" },
    { marketType: "crypto", symbol: "UNKNOWNPAIR" },
  ]);

  assert.equal(prices[0].available, false);
  assert.equal(prices[1].reason, "unsupported");
});
