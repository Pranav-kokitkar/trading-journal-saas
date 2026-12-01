import assert from "node:assert/strict";
import test from "node:test";
import { fetchHistoricalCandlesForTrade } from "./binanceDatafeed.ts";

test("loads XAUUSD historical candles through Binance Tether Gold mapping", async (t) => {
  const originalFetch = globalThis.fetch;
  let requestedUrl;
  globalThis.fetch = async (url) => {
    requestedUrl = new URL(url);
    return {
      ok: true,
      json: async () => ({
        candles: [
          [
            1_795_664_400_000,
            "3620",
            "3625",
            "3618",
            "3622",
            "100",
            1_795_664_459_999,
          ],
        ],
      }),
    };
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const result = await fetchHistoricalCandlesForTrade({
    marketType: "commodities",
    symbol: "XAUUSD",
    canonicalSymbol: "XAUUSD",
    providerSymbol: "GC=F",
    dataProvider: "yahoo",
    entryTime: Date.now() - 60 * 60 * 1000,
  });

  assert.equal(requestedUrl.searchParams.get("symbol"), "XAUTUSDT");
  assert.equal(result.provider, "binance");
  assert.equal(result.symbol, "XAUTUSDT");
  assert.equal(result.candles.length, 1);
  assert.equal(result.candles[0].time, 1_795_664_400);
  assert.equal(result.candles[0].close, 3622);
});
