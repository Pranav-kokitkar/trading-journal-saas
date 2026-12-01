import {
  getBinanceCommodityProviderSymbol,
  getBinanceProviderSymbol,
  getYahooMarketPointValue,
  getYahooMarketProviderSymbol,
  getYahooForexProviderSymbol,
} from "./instrumentSymbols.js";

const toFiniteNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const getInstrumentKey = ({ marketType, symbol } = {}) =>
  `${String(marketType || "").trim().toLowerCase()}|${String(symbol || "").trim().toUpperCase()}`;

export const shouldFallbackToBinanceCommodityQuote = (instrument, quote) =>
  Boolean(getBinanceCommodityProviderSymbol(instrument)) &&
  quote?.available !== true &&
  quote?.reason === "unsupported";

export const getYahooUsdForexSymbol = ({
  marketType,
  symbol,
  canonicalSymbol,
  providerSymbol,
  dataProvider,
} = {}) => {
  if (String(marketType || "").trim().toLowerCase() !== "forex") return null;
  const yahooSymbol = getYahooForexProviderSymbol({
    marketType,
    symbol,
    canonicalSymbol,
    providerSymbol,
    dataProvider,
  });
  return yahooSymbol?.endsWith("USD=X") ? yahooSymbol : null;
};

export const parseYahooChartQuote = (
  providerSymbol,
  candles,
  now = Date.now(),
) => {
  if (!String(providerSymbol || "").trim() || !Array.isArray(candles)) {
    return { available: false, reason: "unsupported" };
  }

  const latest = candles.reduce((current, candle) => {
    const price = toFiniteNumber(candle?.close);
    const time = toFiniteNumber(candle?.time);
    if (price === null || price <= 0 || time === null) return current;
    const asOf = time < 100_000_000_000 ? time * 1000 : time;
    return !current || asOf > current.asOf ? { price, asOf } : current;
  }, null);

  if (
    !latest ||
    latest.asOf > now + 60_000 ||
    now - latest.asOf > 120_000
  ) {
    return { available: false, reason: "stale-or-unavailable" };
  }

  return {
    available: true,
    price: latest.price,
    asOf: latest.asOf,
    maxAgeSeconds: 120,
    providerSymbol,
  };
};

export const parseBinanceKlinesQuote = (
  instrument,
  providerSymbol,
  candles,
  now = Date.now(),
) => {
  const validatedSymbol =
    getBinanceCommodityProviderSymbol({
      ...instrument,
      providerSymbol,
    }) ||
    getBinanceProviderSymbol({
      ...instrument,
      providerSymbol,
    });
  if (validatedSymbol !== providerSymbol || !Array.isArray(candles)) {
    return { available: false, reason: "unsupported" };
  }

  const latest = candles.reduce((current, candle) => {
    const price = toFiniteNumber(Array.isArray(candle) ? candle[4] : candle?.close);
    const time = toFiniteNumber(
      Array.isArray(candle) ? candle[6] ?? candle[0] : candle?.time,
    );
    if (price === null || price <= 0 || time === null) return current;
    const asOf = time < 100_000_000_000 ? time * 1000 : time;
    return !current || asOf > current.asOf ? { price, asOf } : current;
  }, null);

  if (
    !latest ||
    latest.asOf > now + 60_000 ||
    now - latest.asOf > 120_000
  ) {
    return { available: false, reason: "stale-or-unavailable" };
  }

  const currency = providerSymbol.endsWith("USDT")
    ? "USDT"
    : providerSymbol.endsWith("USDC")
      ? "USDC"
      : providerSymbol.endsWith("BUSD")
        ? "BUSD"
        : "USD";
  return {
    available: true,
    price: latest.price,
    currency,
    quoteToUsd: currency === "USD" ? 1 : null,
    asOf: latest.asOf,
    maxAgeSeconds: 120,
    marketType: instrument.marketType,
    symbol: instrument.symbol,
    providerSymbol,
  };
};

export const parseYahooUsdForexQuote = (instrument, candles, now = Date.now()) => {
  const yahooSymbol = getYahooUsdForexSymbol(instrument);
  if (!yahooSymbol) {
    return { available: false, reason: "unsupported" };
  }

  const parsedQuote = parseYahooChartQuote(yahooSymbol, candles, now);
  if (!parsedQuote.available) return parsedQuote;

  return {
    available: true,
    price: parsedQuote.price,
    currency: "USD",
    quoteToUsd: 1,
    asOf: parsedQuote.asOf,
    maxAgeSeconds: parsedQuote.maxAgeSeconds,
    marketType: instrument.marketType,
    symbol: instrument.symbol,
  };
};

export const getYahooStockProviderSymbol = (instrument = {}) => {
  if (String(instrument.marketType || "").trim().toLowerCase() !== "stocks") {
    return null;
  }

  const symbol = String(instrument.symbol || "").trim().toUpperCase();
  const canonicalSymbol = String(instrument.canonicalSymbol || symbol)
    .trim()
    .toUpperCase();
  const providerSymbol = String(instrument.providerSymbol || symbol)
    .trim()
    .toUpperCase();
  const dataProvider = String(instrument.dataProvider || "")
    .trim()
    .toLowerCase();
  if (
    !/^[A-Z0-9.^=-]{1,20}$/.test(symbol) ||
    canonicalSymbol !== symbol ||
    providerSymbol !== symbol ||
    (dataProvider && dataProvider !== "yahoo")
  ) {
    return null;
  }
  return providerSymbol;
};

export const parseYahooStockQuote = (instrument, quote, now = Date.now()) => {
  const providerSymbol = getYahooStockProviderSymbol(instrument);
  if (!providerSymbol) return { available: false, reason: "unsupported" };
  if (!quote?.available) {
    return {
      available: false,
      reason: quote?.reason || "stale-or-unavailable",
    };
  }
  if (String(quote.providerSymbol || "").toUpperCase() !== providerSymbol) {
    return { available: false, reason: "unsupported" };
  }
  if (String(quote.currency || "").trim().toUpperCase() !== "USD") {
    return { available: false, reason: "currency-unavailable" };
  }

  const parsedQuote = parseYahooChartQuote(
    providerSymbol,
    [{ close: quote.price, time: quote.asOf }],
    now,
  );
  if (!parsedQuote.available) return parsedQuote;
  return {
    available: true,
    price: parsedQuote.price,
    currency: "USD",
    quoteToUsd: 1,
    asOf: parsedQuote.asOf,
    maxAgeSeconds: parsedQuote.maxAgeSeconds,
    marketType: instrument.marketType,
    symbol: instrument.symbol,
    providerSymbol,
  };
};

export const parseYahooMarketQuote = (
  instrument,
  quote,
  quoteToUsd,
  now = Date.now(),
) => {
  const providerSymbol = getYahooMarketProviderSymbol(instrument);
  const conversionRate = toFiniteNumber(quoteToUsd);
  const pointValue = getYahooMarketPointValue(instrument);
  if (!providerSymbol || pointValue === null) {
    return { available: false, reason: "unsupported" };
  }
  if (!quote?.available) {
    return {
      available: false,
      reason: quote?.reason || "stale-or-unavailable",
    };
  }
  if (
    String(quote.providerSymbol || "").toUpperCase() !== providerSymbol ||
    !String(quote.currency || "").trim()
  ) {
    return { available: false, reason: "unsupported" };
  }
  if (conversionRate === null || conversionRate <= 0) {
    return { available: false, reason: "currency-unavailable" };
  }

  const parsedQuote = parseYahooChartQuote(
    providerSymbol,
    [{ close: quote.price, time: quote.asOf }],
    now,
  );
  if (!parsedQuote.available) return parsedQuote;
  return {
    available: true,
    price: parsedQuote.price,
    currency: String(quote.currency).trim().toUpperCase(),
    quoteToUsd: conversionRate * pointValue,
    asOf: parsedQuote.asOf,
    maxAgeSeconds: parsedQuote.maxAgeSeconds,
    marketType: instrument.marketType,
    symbol: instrument.symbol,
    providerSymbol,
  };
};

export const calculateUnrealizedMetrics = (trade, quote, now = Date.now()) => {
  if (String(trade?.tradeStatus || "").trim().toLowerCase() !== "live") {
    return { pnl: null, r: null, unavailable: true };
  }
  if (!quote?.available) return { pnl: null, r: null, unavailable: true };

  const price = toFiniteNumber(quote.price);
  const quoteToUsd = toFiniteNumber(quote.quoteToUsd);
  const asOf = toFiniteNumber(quote.asOf);
  const maxAgeMs = toFiniteNumber(quote.maxAgeSeconds) * 1000;
  if (
    price === null ||
    price <= 0 ||
    quoteToUsd === null ||
    quoteToUsd <= 0 ||
    asOf === null ||
    maxAgeMs === null ||
    maxAgeMs <= 0 ||
    asOf > now + 60_000 ||
    now - asOf > maxAgeMs
  ) {
    return { pnl: null, r: null, unavailable: true };
  }

  const entry = toFiniteNumber(trade.entryPrice);
  const stop = toFiniteNumber(
    trade.initialStoplossPrice ?? trade.stoplossPrice,
  );
  const direction = String(trade.tradeDirection || trade.tradedirection || "")
    .trim()
    .toLowerCase();
  if (
    entry === null ||
    entry <= 0 ||
    stop === null ||
    stop <= 0 ||
    !["long", "buy", "short", "sell"].includes(direction)
  ) {
    return { pnl: null, r: null, unavailable: true };
  }

  const exits = Array.isArray(trade.exitedPrice) ? trade.exitedPrice : [];
  const exitedPercent = exits.reduce((total, exit) => {
    const volume = toFiniteNumber(exit?.volume);
    return volume === null || volume < 0 ? NaN : total + volume;
  }, 0);
  if (!Number.isFinite(exitedPercent) || exitedPercent > 100) {
    return { pnl: null, r: null, unavailable: true };
  }
  const remainingFraction = (100 - exitedPercent) / 100;
  if (remainingFraction <= 0) {
    return { pnl: null, r: null, unavailable: true };
  }

  const entryStopDistance = Math.abs(entry - stop);
  const storedRiskAmount = toFiniteNumber(trade.riskAmount);
  const initialRiskAmount = toFiniteNumber(
    trade.initialRiskAmount ?? trade.riskAmount,
  );
  const riskAmount =
    initialRiskAmount !== null && initialRiskAmount > 0
      ? initialRiskAmount
      : storedRiskAmount;
  const riskType = String(trade.riskType || "").toLowerCase();
  let positionSize = toFiniteNumber(trade.positionSize ?? trade.quantity);
  if (positionSize === null || positionSize <= 0) {
    if (
      riskAmount === null ||
      riskAmount <= 0 ||
      entryStopDistance <= 0
    ) {
      return { pnl: null, r: null, unavailable: true };
    }
    const riskConversion = riskType === "lots" ? 1 : quoteToUsd;
    positionSize = riskAmount / (entryStopDistance * riskConversion);
  }
  if (!Number.isFinite(positionSize) || positionSize <= 0) {
    return { pnl: null, r: null, unavailable: true };
  }

  const directionMultiplier = direction === "short" || direction === "sell" ? -1 : 1;
  const grossPnl =
    (price - entry) *
    directionMultiplier *
    positionSize *
    remainingFraction *
    quoteToUsd;
  const fees =
    (Math.max(0, toFiniteNumber(trade.slippage) || 0) +
      Math.max(0, toFiniteNumber(trade.commission) || 0)) *
    remainingFraction;
  const pnl = Number((grossPnl - fees).toFixed(2));

  const riskDenominator =
    initialRiskAmount === null
      ? null
      : initialRiskAmount * (riskType === "lots" ? quoteToUsd : 1);
  const r =
    initialRiskAmount !== null &&
    riskDenominator !== null &&
    riskDenominator > 0
      ? Number((pnl / riskDenominator).toFixed(2))
      : null;

  return { pnl, r, unavailable: false, asOf };
};

export const calculateHistoricalExcursionMetrics = (
  trade,
  candles,
  intervalSeconds = 60,
) => {
  const toTimestamp = (value) => {
    const timestamp =
      typeof value === "string" && !/^\d+(\.\d+)?$/.test(value.trim())
        ? Date.parse(value)
        : Number(value);
    if (!Number.isFinite(timestamp)) return null;
    return timestamp < 100_000_000_000 ? timestamp * 1000 : timestamp;
  };
  const entryTime = toTimestamp(trade?.entryTime ?? trade?.dateTime);
  const exitTime = toTimestamp(trade?.exitTime);
  const intervalMs = Number(intervalSeconds) * 1000;
  const entry = toFiniteNumber(trade?.entryPrice);
  const direction = String(
    trade?.tradeDirection ?? trade?.tradedirection ?? "",
  )
    .trim()
    .toLowerCase();
  if (
    entryTime === null ||
    exitTime === null ||
    exitTime < entryTime ||
    intervalMs <= 0 ||
    entry === null ||
    !["long", "buy", "short", "sell"].includes(direction) ||
    !Array.isArray(candles)
  ) {
    return null;
  }

  const completeCandles = candles.filter((candle) => {
    const time = toTimestamp(candle?.time);
    const high = toFiniteNumber(candle?.high);
    const low = toFiniteNumber(candle?.low);
    return (
      time !== null &&
      time >= entryTime &&
      time + intervalMs <= exitTime &&
      high !== null &&
      low !== null &&
      high > 0 &&
      low > 0
    );
  });
  if (completeCandles.length === 0) return null;

  const low = Math.min(
    entry,
    ...completeCandles.map((candle) => Number(candle.low)),
  );
  const high = Math.max(
    entry,
    ...completeCandles.map((candle) => Number(candle.high)),
  );
  const isShort = direction === "short" || direction === "sell";
  const maxFavorablePrice = isShort
    ? Math.min(entry, low)
    : Math.max(entry, high);
  const maxAdversePrice = isShort
    ? Math.max(entry, high)
    : Math.min(entry, low);
  const favorableDelta = Math.abs(maxFavorablePrice - entry);
  const adverseDelta = Math.abs(maxAdversePrice - entry);
  const symbol = String(trade?.symbol || trade?.canonicalSymbol || "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  const pipSize =
    String(trade?.marketType || "").toLowerCase() === "forex" &&
    symbol.length === 6
      ? symbol.endsWith("JPY")
        ? 0.01
        : 0.0001
      : null;
  const rValues = calculateExcursionRValues(trade, {
    maxFavorablePrice,
    maxAdversePrice,
  });

  return {
    maxFavorablePrice,
    maxAdversePrice,
    mfePoints: pipSize ? null : favorableDelta,
    maePoints: pipSize ? null : adverseDelta,
    mfePips: pipSize ? favorableDelta / pipSize : null,
    maePips: pipSize ? adverseDelta / pipSize : null,
    mfeR: rValues.mfeR,
    maeR: rValues.maeR,
    mfePnl: null,
    maePnl: null,
    unit: pipSize ? "pips" : "points",
    currency: null,
    asOf: new Date(exitTime),
  };
};

export const calculateExcursionRValues = (trade, excursion) => {
  const entry = toFiniteNumber(trade?.entryPrice);
  const initialStop = toFiniteNumber(
    trade?.initialStoplossPrice ?? trade?.stoplossPrice,
  );
  const direction = String(
    trade?.tradeDirection ?? trade?.tradedirection ?? "",
  )
    .trim()
    .toLowerCase();
  const isShort = direction === "short" || direction === "sell";
  const validDirection = ["long", "buy", "short", "sell"].includes(direction);
  const validInitialStop =
    entry !== null &&
    entry > 0 &&
    initialStop !== null &&
    initialStop > 0 &&
    validDirection &&
    (isShort ? initialStop > entry : initialStop < entry);

  if (!validInitialStop) return { mfeR: null, maeR: null };
  const riskDistance = Math.abs(entry - initialStop);
  if (riskDistance <= 0) return { mfeR: null, maeR: null };

  const favorablePrice =
    excursion?.maxFavorablePrice == null
      ? null
      : toFiniteNumber(excursion.maxFavorablePrice);
  const adversePrice =
    excursion?.maxAdversePrice == null
      ? null
      : toFiniteNumber(excursion.maxAdversePrice);
  const storedMfeR =
    excursion?.mfeR == null ? null : toFiniteNumber(excursion.mfeR);
  const storedMaeR =
    excursion?.maeR == null ? null : toFiniteNumber(excursion.maeR);
  const symbol = String(trade?.symbol || trade?.canonicalSymbol || "")
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  const isForex =
    String(trade?.marketType || "").toLowerCase() === "forex";
  const pipSize =
    isForex && symbol.length === 6
      ? symbol.endsWith("JPY")
        ? 0.01
        : 0.0001
      : null;
  const getDelta = (price, points, pips) => {
    if (price !== null) return Math.abs(price - entry);
    if (isForex) {
      const pipValue = pips == null ? null : toFiniteNumber(pips);
      return pipSize !== null && pipValue !== null
        ? Math.abs(pipValue * pipSize)
        : null;
    }
    return points == null ? null : toFiniteNumber(points);
  };
  const mfeDelta = getDelta(
    favorablePrice,
    excursion?.mfePoints,
    excursion?.mfePips,
  );
  const maeDelta = getDelta(
    adversePrice,
    excursion?.maePoints,
    excursion?.maePips,
  );

  return {
    mfeR:
      storedMfeR !== null && storedMfeR >= 0
        ? storedMfeR
        : mfeDelta !== null
          ? Number((mfeDelta / riskDistance).toFixed(4))
          : null,
    maeR:
      storedMaeR !== null && storedMaeR <= 0
        ? storedMaeR
        : maeDelta !== null
          ? Number((-maeDelta / riskDistance).toFixed(4))
          : null,
  };
};
