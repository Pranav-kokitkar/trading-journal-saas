const BINANCE_URL = "https://api.binance.com/api/v3/ticker/24hr";
const BINANCE_KLINES_URL = "https://api.binance.com/api/v3/klines";
const YAHOO_URL = "https://query1.finance.yahoo.com/v8/finance/chart";
const BINANCE_MAX_AGE_MS = 2 * 60 * 1000;
const YAHOO_MAX_AGE_MS = 2 * 60 * 1000;
const MAX_EXCURSION_CANDLES = 950;

const YAHOO_MARKET_INSTRUMENTS = {
  commodities: {
    XAGUSD: {
      providerSymbol: "SI=F",
      legacyProviderSymbols: ["XAGUSD=X"],
      pointValue: 1,
    },
    USOIL: { providerSymbol: "CL=F", pointValue: 1 },
    UKOIL: { providerSymbol: "BZ=F", pointValue: 1 },
    NATGAS: { providerSymbol: "NG=F", pointValue: 1 },
  },
  indices: {
    US30: { providerSymbol: "^DJI", pointValue: 1 },
    US100: { providerSymbol: "^NDX", pointValue: 1 },
    US500: { providerSymbol: "^GSPC", pointValue: 1 },
    GER40: { providerSymbol: "^GDAXI", pointValue: 1 },
    UK100: { providerSymbol: "^FTSE", pointValue: 1 },
  },
  futures: {
    NQ: { providerSymbol: "NQ=F", pointValue: 20 },
    ES: { providerSymbol: "ES=F", pointValue: 50 },
    MNQ: { providerSymbol: "MNQ=F", pointValue: 2 },
    MES: { providerSymbol: "MES=F", pointValue: 5 },
  },
};

const BINANCE_COMMODITY_INSTRUMENTS = {
  XAUUSD: {
    providerSymbol: "XAUTUSDT",
    legacyProviderSymbols: ["GC=F", "XAUUSD=X"],
  },
};

const parseCryptoPair = (value) => {
  const match = String(value || "")
    .trim()
    .toUpperCase()
    .match(/^([A-Z0-9]{2,20})(?:\/|-)?(USDT|USDC|BUSD|USD)$/);
  if (!match) return null;
  return {
    symbol: `${match[1]}${match[2]}`,
    currency: match[2],
  };
};

const parseForexPair = (value) => {
  const match = String(value || "")
    .trim()
    .toUpperCase()
    .replace(/=X$/, "")
    .match(/^([A-Z]{3})(?:\/|-)?([A-Z]{3})$/);
  return match ? { pair: `${match[1]}${match[2]}`, currency: match[2] } : null;
};

const normalizeInstrument = (instrument) => {
  const marketType = String(instrument?.marketType || "").trim().toLowerCase();
  const symbol = String(instrument?.symbol || "").trim().toUpperCase();

  if (marketType === "crypto") {
    const displayPair = parseCryptoPair(symbol);
    const canonicalPair = parseCryptoPair(instrument?.canonicalSymbol);
    const pair = canonicalPair || displayPair;
    if (!pair || !displayPair || displayPair.symbol !== pair.symbol) return null;
    const providerSymbol = String(instrument?.providerSymbol || pair.symbol)
      .trim()
      .toUpperCase();
    const dataProvider = String(instrument?.dataProvider || "")
      .trim()
      .toLowerCase();
    if (
      providerSymbol !== pair.symbol ||
      (dataProvider && dataProvider !== "binance")
    ) {
      return null;
    }
    return {
      marketType,
      symbol,
      canonicalSymbol: pair.symbol,
      providerSymbol,
      currency: pair.currency,
      provider: "binance",
    };
  }

  if (marketType === "forex") {
    const displayPair = parseForexPair(symbol);
    const canonicalPair = parseForexPair(instrument?.canonicalSymbol);
    const parsedPair = canonicalPair || displayPair;
    if (!parsedPair || !displayPair || displayPair.pair !== parsedPair.pair) return null;
    const providerSymbol = String(
      instrument?.providerSymbol || `${parsedPair.pair}=X`,
    )
      .trim()
      .toUpperCase();
    const dataProvider = String(instrument?.dataProvider || "")
      .trim()
      .toLowerCase();
    if (
      providerSymbol !== `${parsedPair.pair}=X` ||
      (dataProvider && dataProvider !== "yahoo")
    ) {
      return null;
    }
    return {
      marketType,
      symbol,
      canonicalSymbol: parsedPair.pair,
      providerSymbol,
      currency: parsedPair.currency,
      provider: "yahoo",
    };
  }

  if (marketType === "stocks" && /^[A-Z0-9.^=-]{1,20}$/.test(symbol)) {
    const canonicalSymbol = String(instrument?.canonicalSymbol || symbol)
      .trim()
      .toUpperCase();
    const providerSymbol = String(instrument?.providerSymbol || symbol)
      .trim()
      .toUpperCase();
    const dataProvider = String(instrument?.dataProvider || "")
      .trim()
      .toLowerCase();
    if (
      providerSymbol !== symbol ||
      canonicalSymbol !== symbol ||
      (dataProvider && dataProvider !== "yahoo")
    ) {
      return null;
    }
    return {
      marketType,
      symbol,
      canonicalSymbol,
      providerSymbol,
      currency: null,
      provider: "yahoo",
    };
  }

  const binanceCommodity = marketType === "commodities"
    ? BINANCE_COMMODITY_INSTRUMENTS[symbol]
    : null;
  if (binanceCommodity) {
    const canonicalSymbol = String(instrument?.canonicalSymbol || symbol)
      .trim()
      .toUpperCase();
    const providerSymbol = String(
      instrument?.providerSymbol || binanceCommodity.providerSymbol,
    )
      .trim()
      .toUpperCase();
    const dataProvider = String(instrument?.dataProvider || "")
      .trim()
      .toLowerCase();
    const isLegacyMapping =
      binanceCommodity.legacyProviderSymbols.includes(providerSymbol) &&
      (!dataProvider || dataProvider === "yahoo");
    if (
      canonicalSymbol !== symbol ||
      (providerSymbol !== binanceCommodity.providerSymbol && !isLegacyMapping) ||
      (dataProvider &&
        dataProvider !== "binance" &&
        !isLegacyMapping)
    ) {
      return null;
    }
    return {
      marketType,
      symbol,
      canonicalSymbol,
      providerSymbol: binanceCommodity.providerSymbol,
      currency: "USDT",
      provider: "binance",
    };
  }

  const yahooInstrument = YAHOO_MARKET_INSTRUMENTS[marketType]?.[symbol];
  if (yahooInstrument) {
    const canonicalSymbol = String(instrument?.canonicalSymbol || symbol)
      .trim()
      .toUpperCase();
    const providerSymbol = String(
      instrument?.providerSymbol || yahooInstrument.providerSymbol,
    )
      .trim()
      .toUpperCase();
    const dataProvider = String(instrument?.dataProvider || "")
      .trim()
      .toLowerCase();
    if (
      canonicalSymbol !== symbol ||
      (!yahooInstrument.legacyProviderSymbols?.includes(providerSymbol) &&
        providerSymbol !== yahooInstrument.providerSymbol) ||
      (dataProvider && dataProvider !== "yahoo")
    ) {
      return null;
    }
    return {
      marketType,
      symbol,
      canonicalSymbol,
      providerSymbol,
      currency: null,
      provider: "yahoo",
      pointValue: yahooInstrument.pointValue,
    };
  }

  return null;
};

const getExcursionInterval = (provider, durationMs) => {
  const day = 24 * 60 * 60 * 1000;
  const choices =
    provider === "binance"
      ? [
          [15 * 60 * 60 * 1000, "1m", 60],
          [3 * day, "5m", 300],
          [10 * day, "15m", 900],
          [39 * day, "1h", 3600],
          [158 * day, "4h", 14_400],
          [(MAX_EXCURSION_CANDLES - 2) * day, "1d", 86_400],
        ]
      : [
          [15 * 60 * 60 * 1000, "1m", 60],
          [3 * day, "5m", 300],
          [10 * day, "15m", 900],
          [40 * day, "60m", 3600],
          [(MAX_EXCURSION_CANDLES - 2) * day, "1d", 86_400],
        ];
  return choices.find(([maxDuration]) => durationMs <= maxDuration) || null;
};

const createMarketPriceService = ({ fetchImpl = fetch, now = Date.now } = {}) => {
  const cache = new Map();
  const unavailableCandleWindows = new Map();

  const fetchBinanceCandles = async ({
    symbol,
    interval,
    startTime,
    endTime,
    limit = 500,
  }) => {
    const numericLimit = Number(limit);
    const query = new URLSearchParams({
      symbol: String(symbol).toUpperCase(),
      interval: String(interval),
      startTime: String(Math.max(0, Number(startTime))),
      endTime: String(Math.max(0, Number(endTime))),
      limit: String(
        Number.isFinite(numericLimit)
          ? Math.min(1000, Math.max(1, numericLimit))
          : 500,
      ),
    });
    const response = await fetchImpl(`${BINANCE_KLINES_URL}?${query.toString()}`, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      const error = new Error(`Binance candles returned ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  };

  const fetchYahooCandles = async ({ symbol, interval, startTime, endTime }) => {
    const query = new URLSearchParams({
      period1: String(Math.max(0, Math.floor(Number(startTime) / 1000))),
      period2: String(Math.max(0, Math.floor(Number(endTime) / 1000))),
      interval: String(interval),
      includePrePost: "false",
      events: "div,splits",
    });
    const response = await fetchImpl(
      `${YAHOO_URL}/${encodeURIComponent(String(symbol))}?${query.toString()}`,
      { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" } },
    );
    if (!response.ok) {
      const error = new Error(`Yahoo candles returned ${response.status}`);
      error.status = response.status;
      throw error;
    }
    const result = (await response.json())?.chart?.result?.[0];
    const quote = result?.indicators?.quote?.[0];
    return {
      currency: result?.meta?.currency || null,
      candles: (result?.timestamp || [])
        .map((time, index) => ({
          time: Number(time),
          open: Number(quote?.open?.[index]),
          high: Number(quote?.high?.[index]),
          low: Number(quote?.low?.[index]),
          close: Number(quote?.close?.[index]),
          volume: Number(quote?.volume?.[index] ?? 0),
        }))
        .filter(
          (candle) =>
            Number.isFinite(candle.time) &&
            Number.isFinite(candle.open) &&
            Number.isFinite(candle.high) &&
            Number.isFinite(candle.low) &&
            Number.isFinite(candle.close),
        ),
    };
  };

  const getExcursionCandles = async (instrument, startTime, endTime) => {
    const normalized = normalizeInstrument(instrument);
    if (!normalized) return { available: false, reason: "unsupported" };

    const durationMs = Number(endTime) - Number(startTime);
    if (
      !Number.isFinite(durationMs) ||
      durationMs <= 0 ||
      !Number.isFinite(Number(startTime)) ||
      !Number.isFinite(Number(endTime))
    ) {
      return { available: false, reason: "invalid-window" };
    }
    const interval = getExcursionInterval(normalized.provider, durationMs);
    if (!interval) return { available: false, reason: "range-too-large" };
    const intervalName = interval[1];
    const intervalSeconds = interval[2];
    const intervalMs = intervalSeconds * 1000;
    const limit = Math.min(
      MAX_EXCURSION_CANDLES,
      Math.ceil(durationMs / intervalMs) + 2,
    );
    const cacheKey = `${normalized.provider}|${normalized.providerSymbol}|${intervalName}|${Math.floor(Number(startTime) / intervalMs)}`;
    const cachedUnavailableUntil = unavailableCandleWindows.get(cacheKey);
    if (cachedUnavailableUntil > now()) {
      return { available: false, reason: "provider-unavailable" };
    }

    try {
      const candles =
        normalized.provider === "binance"
          ? await fetchBinanceCandles({
              symbol: normalized.providerSymbol,
              interval: intervalName,
              startTime,
              endTime,
              limit,
            }).then((rows) =>
              (Array.isArray(rows) ? rows : [])
                .map((row) => ({
                  time: Number(row[0]),
                  high: Number(row[2]),
                  low: Number(row[3]),
                }))
                .filter(
                  (candle) =>
                    Number.isFinite(candle.time) &&
                    Number.isFinite(candle.high) &&
                    Number.isFinite(candle.low),
                ),
            )
          : (
              await fetchYahooCandles({
                symbol: normalized.providerSymbol,
                interval: intervalName,
                startTime,
                endTime,
              })
            ).candles.map((candle) => ({
              ...candle,
              time: candle.time * 1000,
            }));
      if (candles.length === 0) {
        unavailableCandleWindows.set(cacheKey, now() + 5 * 60_000);
        return { available: false, reason: "no-candles" };
      }
      unavailableCandleWindows.delete(cacheKey);
      return {
        available: true,
        provider: normalized.provider,
        providerSymbol: normalized.providerSymbol,
        interval: intervalName,
        intervalSeconds,
        candles,
      };
    } catch (error) {
      unavailableCandleWindows.set(cacheKey, now() + 5 * 60_000);
      console.warn(
        `${normalized.provider} excursion candles unavailable for ${normalized.providerSymbol}:`,
        error.message,
      );
      return { available: false, reason: "provider-error" };
    }
  };

  const fetchYahooQuote = async (symbol, allowMarketMetadata = false) => {
    const key = `yahoo:${symbol}`;
    const cached = cache.get(key);
    if (
      cached &&
      now() - cached.cachedAt < 60_000 &&
      now() - cached.value.asOf <= YAHOO_MAX_AGE_MS
    ) {
      return cached.value;
    }

    try {
      const currentTime = Math.floor(now() / 1000);
      const query = new URLSearchParams({
        period1: String(currentTime - 86_400),
        period2: String(currentTime + 60),
        interval: "1m",
        includePrePost: "false",
      });
      const response = await fetchImpl(
        `${YAHOO_URL}/${encodeURIComponent(symbol)}?${query.toString()}`,
        { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" } },
      );
      if (!response.ok) return null;

      const result = (await response.json())?.chart?.result?.[0];
      const marketState = String(result?.meta?.marketState || "").toUpperCase();
      const timestamps = result?.timestamp || [];
      const closes = result?.indicators?.quote?.[0]?.close || [];
      let latest = null;
      for (let index = timestamps.length - 1; index >= 0; index -= 1) {
        const price = Number(closes[index]);
        const asOf = Number(timestamps[index]) * 1000;
        if (Number.isFinite(price) && price > 0 && Number.isFinite(asOf)) {
          latest = { price, asOf, currency: result?.meta?.currency || null };
          break;
        }
      }

      if (allowMarketMetadata) {
        const price = Number(result?.meta?.regularMarketPrice);
        const asOf = Number(result?.meta?.regularMarketTime) * 1000;
        if (
          Number.isFinite(price) &&
          price > 0 &&
          Number.isFinite(asOf) &&
          (!latest || asOf >= latest.asOf)
        ) {
          latest = { price, asOf, currency: result?.meta?.currency || null };
        }
      }

      if (!latest || latest.asOf > now() + 60_000) {
        return null;
      }
      if (now() - latest.asOf > YAHOO_MAX_AGE_MS) {
        return allowMarketMetadata && marketState === "CLOSED"
          ? {
              available: false,
              marketState,
              lastPrice: latest.price,
              lastAsOf: latest.asOf,
              currency: latest.currency,
            }
          : null;
      }

      const freshQuote = { ...latest, available: true, marketState };
      cache.set(key, { value: freshQuote, cachedAt: now() });
      return freshQuote;
    } catch (error) {
      console.warn(`Yahoo market price unavailable for ${symbol}:`, error.message);
      return null;
    }
  };

  const getCurrencyToUsd = async (currency) => {
    if (currency === "USD") return { rate: 1, asOf: now() };
    if (currency === "USDT" || currency === "USDC" || currency === "BUSD") {
      const quote = await fetchYahooQuote(`${currency}-USD`);
      return quote?.available === true
        ? { rate: quote.price, asOf: quote.asOf }
        : null;
    }

    const direct = await fetchYahooQuote(`${currency}USD=X`);
    if (
      direct?.available === true &&
      direct.currency &&
      Number.isFinite(direct.price) &&
      direct.price > 0
    ) {
      return { rate: direct.price, asOf: direct.asOf };
    }

    const inverse = await fetchYahooQuote(`USD${currency}=X`);
    if (inverse?.available === true && inverse.price > 0) {
      return { rate: 1 / inverse.price, asOf: inverse.asOf };
    }
    return null;
  };

  const getPrices = async (instruments) => {
    const nowMs = now();
    const requested = Array.isArray(instruments) ? instruments : [];
    const resolved = requested.map((instrument) => ({
      instrument,
      normalized: normalizeInstrument(instrument),
    }));
    const results = new Array(resolved.length);
    const binanceItems = [];

    resolved.forEach(({ instrument, normalized }, index) => {
      if (!normalized) {
        results[index] = {
          marketType: instrument?.marketType,
          symbol: instrument?.symbol,
          available: false,
          reason: "unsupported",
        };
        return;
      }
      const cacheKey = `price:${normalized.provider}:${normalized.providerSymbol}`;
      const cached = cache.get(cacheKey);
      const ttl = normalized.provider === "binance" ? 15_000 : 60_000;
      const cachedQuoteAge = cached?.value?.asOf == null
        ? null
        : nowMs - Number(cached.value.asOf);
      const cachedQuoteIsFresh =
        cachedQuoteAge === null ||
        (cachedQuoteAge >= 0 &&
          cachedQuoteAge <= Number(cached.value.maxAgeSeconds || 0) * 1000);
      if (cached && nowMs - cached.cachedAt < ttl && cachedQuoteIsFresh) {
        results[index] = { ...cached.value, marketType: normalized.marketType, symbol: normalized.symbol };
      } else if (normalized.provider === "binance") {
        binanceItems.push({ index, normalized, cacheKey });
      }
    });

    if (binanceItems.length > 0) {
      try {
        const symbols = [...new Set(binanceItems.map(({ normalized }) => normalized.providerSymbol))];
        const query = new URLSearchParams({ symbols: JSON.stringify(symbols) });
        const response = await fetchImpl(`${BINANCE_URL}?${query.toString()}`, {
          headers: { Accept: "application/json" },
        });
        let quotes;
        if (response.ok) {
          quotes = await response.json();
        } else if (response.status === 400 && symbols.length > 1) {
          quotes = [];
          for (let start = 0; start < symbols.length; start += 4) {
            const individualQuotes = await Promise.all(
              symbols.slice(start, start + 4).map(async (symbol) => {
                const singleQuery = new URLSearchParams({
                  symbols: JSON.stringify([symbol]),
                });
                const singleResponse = await fetchImpl(
                  `${BINANCE_URL}?${singleQuery.toString()}`,
                  { headers: { Accept: "application/json" } },
                );
                return singleResponse.ok ? singleResponse.json() : [];
              }),
            );
            quotes.push(...individualQuotes.flat());
          }
        } else {
          throw new Error(`Binance returned ${response.status}`);
        }
        const bySymbol = new Map(
          (Array.isArray(quotes) ? quotes : []).map((quote) => [quote.symbol, quote]),
        );
        for (const { index, normalized, cacheKey } of binanceItems) {
          const quote = bySymbol.get(normalized.providerSymbol);
          const price = Number(quote?.lastPrice);
          const asOf = Number(quote?.closeTime);
          const valid =
            Number.isFinite(price) &&
            price > 0 &&
            Number.isFinite(asOf) &&
            asOf <= now() + 60_000 &&
            now() - asOf <= BINANCE_MAX_AGE_MS;
          const value = valid
            ? {
                available: true,
                price,
                currency: normalized.currency,
                asOf,
                maxAgeSeconds: BINANCE_MAX_AGE_MS / 1000,
              }
            : { available: false, reason: quote ? "stale" : "unsupported" };
          cache.set(cacheKey, { value, cachedAt: now() });
          results[index] = {
            ...value,
            marketType: normalized.marketType,
            symbol: normalized.symbol,
          };
        }
      } catch (error) {
        console.warn("Binance market prices unavailable:", error.message);
        for (const { index, normalized } of binanceItems) {
          results[index] = {
            marketType: normalized.marketType,
            symbol: normalized.symbol,
            available: false,
            reason: "provider-error",
          };
        }
      }
    }

    const yahooItems = resolved
      .map(({ normalized }, index) => ({ index, normalized }))
      .filter(({ normalized, index }) => normalized?.provider === "yahoo" && !results[index]);
    for (let start = 0; start < yahooItems.length; start += 4) {
      await Promise.all(
        yahooItems.slice(start, start + 4).map(async ({ index, normalized }) => {
          const cacheKey = `price:yahoo:${normalized.providerSymbol}`;
          const quote = await fetchYahooQuote(
            normalized.providerSymbol,
            ["commodities", "indices", "futures", "stocks"].includes(normalized.marketType),
          );
          if (
            quote?.available === false &&
            quote.marketState === "CLOSED" &&
            Number.isFinite(Number(quote.lastPrice)) &&
            Number.isFinite(Number(quote.lastAsOf))
          ) {
            const value = {
              available: false,
              reason: "market-closed",
              marketState: quote.marketState,
              lastPrice: quote.lastPrice,
              lastAsOf: quote.lastAsOf,
            };
            cache.set(cacheKey, { value, cachedAt: now() });
            results[index] = {
              ...value,
              marketType: normalized.marketType,
              symbol: normalized.symbol,
            };
            return;
          }
          const currency = normalized.currency || quote?.currency;
          const conversion =
            quote?.available === true && currency
              ? await getCurrencyToUsd(currency)
              : null;
          const valid =
            quote?.available === true &&
            conversion &&
            Number.isFinite(conversion.rate) &&
            conversion.rate > 0;
          const value = valid
            ? {
                available: true,
                price: quote.price,
                currency,
                quoteToUsd: conversion.rate * (normalized.pointValue || 1),
                asOf: quote.asOf,
                maxAgeSeconds: YAHOO_MAX_AGE_MS / 1000,
                marketState: quote.marketState,
              }
            : {
                available: false,
                reason: quote ? "currency-unavailable" : "stale-or-unavailable",
              };
          cache.set(cacheKey, { value, cachedAt: now() });
          results[index] = {
            ...value,
            marketType: normalized.marketType,
            symbol: normalized.symbol,
          };
        }),
      );
    }

    const cryptoItems = resolved
      .map(({ normalized }, index) => ({ index, normalized }))
      .filter(({ normalized, index }) => normalized?.provider === "binance" && results[index]?.available);
    const cryptoConversions = new Map();
    for (const { index, normalized } of cryptoItems) {
      const current = results[index];
      let conversion = current.currency === "USD"
        ? { rate: 1, asOf: current.asOf }
        : cryptoConversions.get(current.currency);
      if (!conversion) {
        conversion = await getCurrencyToUsd(current.currency);
        if (conversion) cryptoConversions.set(current.currency, conversion);
      }
      if (!conversion) {
        results[index] = { ...current, available: false, reason: "currency-unavailable" };
      } else {
        results[index] = {
          ...current,
          quoteToUsd: conversion.rate,
          asOf: Math.min(current.asOf, conversion.asOf),
        };
      }
    }

    return results;
  };

  return {
    getPrices,
    getExcursionCandles,
    fetchBinanceCandles,
    fetchYahooCandles,
  };
};

const marketPriceService = createMarketPriceService();

module.exports = { createMarketPriceService, marketPriceService, normalizeInstrument };
