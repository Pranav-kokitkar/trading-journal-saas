import { useEffect, useMemo, useState } from "react";
import { API_BASE_URL } from "../config/api";
import { useAuth } from "../store/Auth";
import {
  calculateUnrealizedMetrics,
  getYahooStockProviderSymbol,
  getInstrumentKey,
  getYahooUsdForexSymbol,
  parseYahooMarketQuote,
  parseBinanceKlinesQuote,
  parseYahooChartQuote,
  parseYahooStockQuote,
  parseYahooUsdForexQuote,
  shouldFallbackToBinanceCommodityQuote,
} from "../utils/unrealizedMetrics";
import {
  getBinanceCommodityProviderSymbol,
  getBinanceProviderSymbol,
  getYahooMarketProviderSymbol,
} from "../utils/instrumentSymbols";

const REFRESH_INTERVAL_MS = 60_000;
const MAX_QUOTE_AGE_MS = 120_000;
const legacyCurrencyQuotes = new Map();

const fetchLegacyYahooQuote = async (symbol, signal) => {
  const now = Math.floor(Date.now() / 1000);
  const params = new URLSearchParams({
    symbol,
    interval: "1m",
    period1: String(now - 3600),
    period2: String(now + 60),
  });

  const response = await fetch(
    `${API_BASE_URL}/market-data/yahoo/chart?${params.toString()}`,
    { signal },
  );
  if (!response.ok) {
    throw new Error(`Yahoo chart fallback failed for ${symbol}: HTTP ${response.status}`);
  }

  const data = await response.json();
  return {
    ...parseYahooChartQuote(symbol, data?.candles),
    currency: String(data?.currency || "").trim().toUpperCase(),
  };
};

const fetchLegacyCurrencyToUsd = async (currency, signal) => {
  if (currency === "USD") return { rate: 1, asOf: Date.now() };

  const cached = legacyCurrencyQuotes.get(currency);
  if (
    cached &&
    Date.now() - cached.asOf <= MAX_QUOTE_AGE_MS &&
    cached.asOf <= Date.now() + 60_000
  ) {
    return cached;
  }

  let quote;
  let rate;
  if (["USDT", "USDC", "BUSD"].includes(currency)) {
    quote = await fetchLegacyYahooQuote(`${currency}-USD`, signal);
    rate = quote.price;
  } else {
    quote = await fetchLegacyYahooQuote(`${currency}USD=X`, signal);
    if (quote.available && quote.currency === "USD") {
      rate = quote.price;
    } else {
      quote = await fetchLegacyYahooQuote(`USD${currency}=X`, signal);
      if (quote.available && quote.currency === currency) {
        rate = 1 / quote.price;
      }
    }
  }
  if (!quote?.available || !Number.isFinite(rate) || rate <= 0) return null;
  const conversion = { rate, asOf: quote.asOf };
  legacyCurrencyQuotes.set(currency, conversion);
  return conversion;
};

const fetchLegacyForexQuote = async (instrument, signal) => {
  const yahooSymbol = getYahooUsdForexSymbol(instrument);
  if (!yahooSymbol) {
    return { ...instrument, available: false, reason: "unsupported" };
  }

  const quote = await fetchLegacyYahooQuote(yahooSymbol, signal);
  if (!quote.available) {
    console.warn(
      `Yahoo chart fallback has no fresh quote for ${instrument.symbol}: ${quote.reason}`,
    );
    return { ...instrument, available: false, reason: quote.reason };
  }

  return parseYahooUsdForexQuote(
    instrument,
    [{ time: quote.asOf, close: quote.price }],
  );
};

const fetchLegacyStockQuote = async (instrument, signal) => {
  const providerSymbol = getYahooStockProviderSymbol(instrument);
  if (!providerSymbol) {
    return { ...instrument, available: false, reason: "unsupported" };
  }
  const quote = await fetchLegacyYahooQuote(providerSymbol, signal);
  return {
    ...instrument,
    ...parseYahooStockQuote(instrument, quote),
  };
};

const fetchLegacyYahooMarketQuote = async (instrument, signal) => {
  const providerSymbol = getYahooMarketProviderSymbol(instrument);
  if (!providerSymbol) {
    return { ...instrument, available: false, reason: "unsupported" };
  }

  const quote = await fetchLegacyYahooQuote(providerSymbol, signal);
  if (!quote.available) {
    return { ...instrument, available: false, reason: quote.reason };
  }
  const conversion = await fetchLegacyCurrencyToUsd(quote.currency, signal);
  if (!conversion) {
    return { ...instrument, available: false, reason: "currency-unavailable" };
  }
  const parsedQuote = parseYahooMarketQuote(
    instrument,
    { ...quote, providerSymbol },
    conversion.rate,
  );
  if (!parsedQuote.available) return { ...instrument, ...parsedQuote };
  return {
    ...instrument,
    ...parsedQuote,
    asOf: Math.min(parsedQuote.asOf, conversion.asOf),
  };
};

const fetchLegacyCryptoQuote = async (instrument, signal) => {
  const providerSymbol =
    getBinanceCommodityProviderSymbol(instrument) ||
    getBinanceProviderSymbol(instrument);
  if (!providerSymbol) {
    return { ...instrument, available: false, reason: "unsupported" };
  }

  const now = Date.now();
  const params = new URLSearchParams({
    symbol: providerSymbol,
    interval: "1m",
    startTime: String(now - 5 * 60_000),
    endTime: String(now + 60_000),
    limit: "5",
  });
  const response = await fetch(
    `${API_BASE_URL}/market-data/binance/klines?${params.toString()}`,
    { signal },
  );
  if (!response.ok) {
    throw new Error(
      `Binance candle fallback failed for ${providerSymbol}: HTTP ${response.status}`,
    );
  }

  const data = await response.json();
  const quote = parseBinanceKlinesQuote(
    instrument,
    providerSymbol,
    data?.candles,
  );
  if (!quote.available) return quote;

  const conversion = await fetchLegacyCurrencyToUsd(quote.currency, signal);
  if (!conversion) {
    return { ...instrument, available: false, reason: "currency-unavailable" };
  }

  return {
    ...quote,
    quoteToUsd: conversion.rate,
    asOf: Math.min(quote.asOf, conversion.asOf),
  };
};

const fetchLegacyMarketQuotes = async (instruments, signal) => {
  const quotes = [];
  for (let start = 0; start < instruments.length; start += 4) {
    const batch = await Promise.all(
      instruments.slice(start, start + 4).map(async (instrument) => {
        try {
          const marketType = String(instrument.marketType || "").toLowerCase();
          if (marketType === "forex") {
            return await fetchLegacyForexQuote(instrument, signal);
          }
          if (marketType === "crypto") {
            return await fetchLegacyCryptoQuote(instrument, signal);
          }
          if (marketType === "stocks") {
            return await fetchLegacyStockQuote(instrument, signal);
          }
          if (
            marketType === "commodities" &&
            getBinanceCommodityProviderSymbol(instrument)
          ) {
            return await fetchLegacyCryptoQuote(instrument, signal);
          }
          if (["commodities", "indices", "futures"].includes(marketType)) {
            return await fetchLegacyYahooMarketQuote(instrument, signal);
          }
          return { ...instrument, available: false, reason: "unsupported" };
        } catch (error) {
          if (error?.name === "AbortError") throw error;
          console.warn(
            `Legacy market-price fallback unavailable for ${instrument.symbol}:`,
            error,
          );
          return { ...instrument, available: false, reason: "provider-error" };
        }
      }),
    );
    quotes.push(...batch);
  }
  return quotes;
};

export const useUnrealizedMetrics = (trades = []) => {
  const { authorizationToken } = useAuth();
  const [quotes, setQuotes] = useState({});
  const [persistedExcursions, setPersistedExcursions] = useState({});
  const openTrades = useMemo(
    () =>
      trades.filter(
        (trade) => String(trade?.tradeStatus || "").trim().toLowerCase() === "live",
      ),
    [trades],
  );
  const instruments = useMemo(() => {
    const distinct = new Map();
    openTrades.forEach((trade) => {
      const key = getInstrumentKey(trade);
      if (!distinct.has(key)) {
        distinct.set(key, {
          marketType: trade.marketType,
          symbol: trade.symbol,
          canonicalSymbol: trade.canonicalSymbol,
          providerSymbol: trade.providerSymbol,
          dataProvider: trade.dataProvider,
        });
      }
    });
    return [...distinct.values()];
  }, [openTrades]);
  const instrumentSignature = JSON.stringify(instruments);
  const tradeReferencesSignature = JSON.stringify(
    openTrades.map((trade) => ({
      tradeId: trade?._id ?? trade?.id ?? null,
      instrumentKey: getInstrumentKey(trade),
    })),
  );

  useEffect(() => {
    const requestedInstruments = JSON.parse(instrumentSignature);
    const requestedTrades = JSON.parse(tradeReferencesSignature);
    if (requestedInstruments.length === 0) {
      setQuotes({});
      return undefined;
    }

    let active = true;
    let controller;
    const refresh = async () => {
      controller?.abort();
      controller = new AbortController();
      try {
        const instrumentBatches = [];
        for (let start = 0; start < requestedInstruments.length; start += 25) {
          const instruments = requestedInstruments.slice(start, start + 25);
          const instrumentKeys = new Set(instruments.map(getInstrumentKey));
          instrumentBatches.push({
            instruments,
            trades: requestedTrades.filter((trade) =>
              instrumentKeys.has(trade.instrumentKey) &&
              /^[a-f\d]{24}$/i.test(String(trade.tradeId || "")),
            ),
          });
        }
        const priceBatches = [];
        for (let start = 0; start < instrumentBatches.length; start += 2) {
          const batchResults = await Promise.all(
            instrumentBatches
              .slice(start, start + 2)
              .map(async ({ instruments, trades }) => {
                try {
                  const response = await fetch(
                    `${API_BASE_URL}/market-data/prices`,
                    {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        ...(authorizationToken
                          ? { Authorization: authorizationToken }
                          : {}),
                      },
                      body: JSON.stringify({
                        instruments,
                        trades: authorizationToken ? trades : undefined,
                      }),
                      signal: controller.signal,
                    },
                  );
                  if (response.status === 404) {
                    if (trades.length > 0) {
                      console.warn(
                        "Market-data route is unavailable; open-trade excursions cannot be persisted.",
                      );
                    }
                    return {
                      prices: await fetchLegacyMarketQuotes(
                        instruments,
                        controller.signal,
                      ),
                      excursions: [],
                    };
                  }
                  if (!response.ok) {
                    throw new Error(
                      `Market data request failed (${response.status})`,
                    );
                  }
                  const data = await response.json();
                  const prices = Array.isArray(data?.prices)
                    ? data.prices
                    : [];
                  const excursions = Array.isArray(data?.excursions)
                    ? data.excursions
                    : [];
                  const returnedTradeIds = new Set(
                    excursions.map((item) => String(item?.tradeId ?? "")),
                  );
                  if (
                    trades.some(
                      (trade) => !returnedTradeIds.has(String(trade.tradeId)),
                    )
                  ) {
                    console.warn(
                      "Market-data response omitted persisted excursions for one or more open trades.",
                    );
                  }
                  const unsupportedGold = instruments.filter((instrument) =>
                    shouldFallbackToBinanceCommodityQuote(
                      instrument,
                      prices.find(
                        (quote) =>
                          getInstrumentKey(quote) ===
                          getInstrumentKey(instrument),
                      ),
                    ),
                  );
                  if (unsupportedGold.length === 0) {
                    return { prices, excursions };
                  }

                  const fallbackQuotes = await fetchLegacyMarketQuotes(
                    unsupportedGold,
                    controller.signal,
                  );
                  const fallbackByKey = new Map(
                    fallbackQuotes.map((quote) => [
                      getInstrumentKey(quote),
                      quote,
                    ]),
                  );
                  return {
                    prices: prices.map(
                      (quote) =>
                        fallbackByKey.get(getInstrumentKey(quote)) || quote,
                    ),
                    excursions,
                  };
                } catch (error) {
                  if (error?.name === "AbortError") throw error;
                  console.warn(
                    "Unable to refresh open-trade market prices:",
                    error,
                  );
                  return {
                    prices: instruments.map((instrument) => ({
                      ...instrument,
                      available: false,
                      reason: "provider-error",
                    })),
                    excursions: [],
                  };
                }
              }),
          );
          priceBatches.push(...batchResults);
        }
        if (!active) return;
        const nextQuotes = {};
        priceBatches.flatMap((batch) => batch.prices).forEach((quote) => {
          nextQuotes[getInstrumentKey(quote)] = quote;
        });
        setQuotes(nextQuotes);
        const recordedExcursions = priceBatches.flatMap(
          (batch) => batch.excursions,
        );
        if (recordedExcursions.length > 0) {
          setPersistedExcursions((previous) => ({
            ...previous,
            ...Object.fromEntries(
              recordedExcursions.map(({ tradeId, excursion }) => [
                String(tradeId),
                excursion,
              ]),
            ),
          }));
        }
      } catch (error) {
        if (error?.name !== "AbortError" && active) {
          console.warn("Unable to refresh open-trade market prices:", error);
          setQuotes({});
        }
      }
    };

    refresh();
    const timer = window.setInterval(refresh, REFRESH_INTERVAL_MS);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(timer);
    };
  }, [authorizationToken, instrumentSignature, tradeReferencesSignature]);

  return useMemo(() => {
    const metrics = {};
    openTrades.forEach((trade) => {
      const key = trade._id ?? trade.id ?? trade.tradeNumber;
      if (key == null) return;
      const quote = quotes[getInstrumentKey(trade)];
      const quotePrice = Number(quote?.price);
      const quoteAsOf = Number(quote?.asOf);
      const maxAgeMs = Number(quote?.maxAgeSeconds) * 1000;
      const now = Date.now();
      const currentPrice =
        quote?.available === true &&
        Number.isFinite(quotePrice) &&
        quotePrice > 0 &&
        Number.isFinite(quoteAsOf) &&
        Number.isFinite(maxAgeMs) &&
        maxAgeMs > 0 &&
        quoteAsOf <= now + 60_000 &&
        now - quoteAsOf <= Math.min(maxAgeMs, MAX_QUOTE_AGE_MS)
          ? quotePrice
          : null;
      metrics[String(key)] = calculateUnrealizedMetrics(
        trade,
        quote,
      );
      metrics[String(key)].currentPrice = currentPrice;
      metrics[String(key)].quote = quote || null;
      metrics[String(key)].excursion =
        persistedExcursions[String(key)] || trade.excursions || null;
    });
    return metrics;
  }, [openTrades, persistedExcursions, quotes]);
};
