import assert from "node:assert/strict";
import test from "node:test";
import {
  getBinanceProviderSymbol,
  getBinanceCommodityProviderSymbol,
  getInstrumentProviderLabel,
  findInstrumentBySymbol,
  getYahooMarketPointValue,
  getYahooMarketProviderSymbol,
  getYahooForexProviderSymbol,
  normalizeBinanceSymbol,
  searchInstruments,
} from "./instrumentSymbols.js";

test("searches verified instruments by name and returns provider metadata", () => {
  const solana = searchInstruments("crypto", "solana");
  assert.deepEqual(
    solana.map(({ displaySymbol, providerSymbol }) => [
      displaySymbol,
      providerSymbol,
    ]),
    [
      ["SOL/USD", "SOLUSD"],
      ["SOL/USDT", "SOLUSDT"],
    ],
  );
  assert.equal(getInstrumentProviderLabel(solana[0]), "Binance · Binance Spot");
  assert.equal(searchInstruments("forex", "eurusd")[0].providerSymbol, "EURUSD=X");
  assert.equal(findInstrumentBySymbol("crypto", "SOLUSD").providerSymbol, "SOLUSD");
  assert.equal(findInstrumentBySymbol("crypto", "SOL/USDT").providerSymbol, "SOLUSDT");
});

test("searches common Binance crypto pairs with exact provider symbols", () => {
  const symbols = [
    "ADAUSDT",
    "DOGEUSDT",
    "TRXUSDT",
    "LINKUSDT",
    "AVAXUSDT",
    "DOTUSDT",
    "LTCUSDT",
    "BCHUSDT",
    "UNIUSDT",
    "ATOMUSDT",
    "NEARUSDT",
    "SHIBUSDT",
  ];

  for (const symbol of symbols) {
    const instrument = findInstrumentBySymbol(
      "crypto",
      `${symbol.slice(0, -4)}/USDT`,
    );
    assert.equal(instrument?.providerSymbol, symbol);
    assert.equal(
      getBinanceProviderSymbol({
        ...instrument,
        symbol: instrument.displaySymbol,
      }),
      symbol,
    );
    assert.equal(instrument?.dataProvider, "binance");
  }
});

test("searches common Yahoo Forex pairs using exact =X symbols", () => {
  const pairs = [
    ["GBP/USD", "GBPUSD=X"],
    ["USD/JPY", "USDJPY=X"],
    ["AUD/USD", "AUDUSD=X"],
    ["USD/CAD", "USDCAD=X"],
    ["USD/CHF", "USDCHF=X"],
    ["NZD/USD", "NZDUSD=X"],
    ["EUR/GBP", "EURGBP=X"],
    ["EUR/JPY", "EURJPY=X"],
    ["GBP/JPY", "GBPJPY=X"],
  ];

  for (const [displaySymbol, providerSymbol] of pairs) {
    const instrument = findInstrumentBySymbol("forex", displaySymbol);
    assert.equal(instrument?.providerSymbol, providerSymbol);
    assert.equal(
      getYahooForexProviderSymbol({
        ...instrument,
        symbol: instrument.displaySymbol,
      }),
      providerSymbol,
    );
    assert.equal(
      searchInstruments("forex", instrument.name)[0]?.displaySymbol,
      displaySymbol,
    );
  }
});

test("searches common Yahoo stock tickers without changing their symbols", () => {
  const stocks = [
    ["Apple", "AAPL"],
    ["Microsoft", "MSFT"],
    ["NVIDIA", "NVDA"],
    ["Amazon", "AMZN"],
    ["Alphabet", "GOOGL"],
    ["Meta Platforms", "META"],
    ["Tesla", "TSLA"],
    ["JPMorgan Chase", "JPM"],
    ["Visa", "V"],
  ];

  for (const [name, symbol] of stocks) {
    const instrument = findInstrumentBySymbol("stocks", symbol);
    assert.equal(instrument?.name, name);
    assert.equal(instrument?.canonicalSymbol, symbol);
    assert.equal(instrument?.providerSymbol, symbol);
    assert.equal(instrument?.dataProvider, "yahoo");
    assert.equal(searchInstruments("stocks", name)[0]?.displaySymbol, symbol);
  }
});

test("maps requested commodities, indices, and continuous futures explicitly", () => {
  const cases = [
    ["commodities", "XAGUSD", "SI=F", 1],
    ["commodities", "USOIL", "CL=F", 1],
    ["commodities", "UKOIL", "BZ=F", 1],
    ["commodities", "NATGAS", "NG=F", 1],
    ["indices", "US30", "^DJI", 1],
    ["indices", "US100", "^NDX", 1],
    ["indices", "US500", "^GSPC", 1],
    ["indices", "GER40", "^GDAXI", 1],
    ["indices", "UK100", "^FTSE", 1],
    ["futures", "NQ", "NQ=F", 20],
    ["futures", "ES", "ES=F", 50],
    ["futures", "MNQ", "MNQ=F", 2],
    ["futures", "MES", "MES=F", 5],
  ];

  for (const [marketType, symbol, providerSymbol, pointValue] of cases) {
    const instrument = findInstrumentBySymbol(marketType, symbol);
    assert.equal(instrument?.canonicalSymbol, symbol);
    assert.equal(instrument?.providerSymbol, providerSymbol);
    assert.equal(
      getYahooMarketProviderSymbol({
        ...instrument,
        symbol: instrument.displaySymbol,
      }),
      providerSymbol,
    );
    assert.equal(getYahooMarketPointValue(instrument), pointValue);
  }
});

test("rejects mismatched and expiry-specific futures symbols", () => {
  assert.equal(
    getYahooMarketProviderSymbol({
      marketType: "futures",
      symbol: "ES",
      canonicalSymbol: "ES",
      providerSymbol: "NQ=F",
      dataProvider: "yahoo",
    }),
    null,
  );
  assert.equal(
    getYahooMarketProviderSymbol({
      marketType: "futures",
      symbol: "ESH26",
      canonicalSymbol: "ESH26",
      providerSymbol: "ES=F",
      dataProvider: "yahoo",
    }),
    null,
  );
});

test("maps XAUUSD and legacy gold symbols to Binance Tether Gold", () => {
  assert.equal(
    getBinanceCommodityProviderSymbol({
      marketType: "commodities",
      symbol: "XAUUSD",
      canonicalSymbol: "XAUUSD",
      providerSymbol: "XAUTUSDT",
      dataProvider: "binance",
    }),
    "XAUTUSDT",
  );
  for (const providerSymbol of ["XAUUSD=X", "GC=F"]) {
    assert.equal(
      getBinanceCommodityProviderSymbol({
        marketType: "commodities",
        symbol: "XAUUSD",
        canonicalSymbol: "XAUUSD",
        providerSymbol,
        dataProvider: "yahoo",
      }),
      "XAUTUSDT",
    );
  }
  assert.equal(
    getBinanceCommodityProviderSymbol({
      marketType: "commodities",
      symbol: "XAUUSD",
      canonicalSymbol: "XAUUSD",
      providerSymbol: "AAPL",
      dataProvider: "yahoo",
    }),
    null,
  );
});

test("distinguishes selected provider mappings from legacy chart normalization", () => {
  assert.equal(
    getBinanceProviderSymbol({
      marketType: "crypto",
      symbol: "SOL/USD",
      canonicalSymbol: "SOLUSD",
      providerSymbol: "SOLUSD",
      dataProvider: "binance",
    }),
    "SOLUSD",
  );
  assert.equal(
    normalizeBinanceSymbol({ marketType: "crypto", symbol: "SOLUSD" }),
    "SOLUSDT",
  );
  assert.equal(
    normalizeBinanceSymbol({
      marketType: "crypto",
      symbol: "SOL/USD",
      canonicalSymbol: "SOLUSD",
      providerSymbol: "SOLUSD",
      dataProvider: "binance",
    }),
    "SOLUSD",
  );
});

test("rejects mismatched selected provider symbols and unsupported market types", () => {
  assert.equal(
    getBinanceProviderSymbol({
      marketType: "crypto",
      symbol: "SOL/USD",
      canonicalSymbol: "SOLUSD",
      providerSymbol: "SOLUSDT",
      dataProvider: "binance",
    }),
    null,
  );
  assert.equal(
    getBinanceProviderSymbol({ marketType: "futures", symbol: "ES=F" }),
    null,
  );
  assert.equal(searchInstruments("stocks", "AAPL")[0].providerSymbol, "AAPL");
});
