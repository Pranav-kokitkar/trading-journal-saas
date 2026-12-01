const numberOrNull = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const timestampOrNull = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const timestamp =
    value instanceof Date
      ? value.getTime()
      : typeof value === "string" && !/^\d+(\.\d+)?$/.test(value.trim())
        ? Date.parse(value)
        : Number(value);
  if (!Number.isFinite(timestamp)) return null;
  return timestamp < 100_000_000_000 ? timestamp * 1000 : timestamp;
};

const isForex = (trade) =>
  String(trade?.marketType || "").trim().toLowerCase() === "forex";

const getPipSize = (trade) => {
  const symbol = String(trade?.symbol || trade?.canonicalSymbol || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, "");
  if (symbol.length !== 6) return null;
  return symbol.endsWith("JPY") ? 0.01 : 0.0001;
};

const getPositionSize = (trade, quoteToUsd, initialStopDistance) => {
  const explicitSize = numberOrNull(trade?.positionSize ?? trade?.quantity);
  if (explicitSize !== null && explicitSize > 0) return explicitSize;

  const riskAmount = numberOrNull(
    trade?.initialRiskAmount ?? trade?.riskAmount,
  );
  if (riskAmount === null || riskAmount <= 0) return null;
  if (String(trade?.riskType || "").toLowerCase() === "lots") {
    return initialStopDistance > 0
      ? riskAmount / initialStopDistance
      : null;
  }
  if (
    initialStopDistance <= 0 ||
    quoteToUsd === null ||
    quoteToUsd <= 0
  ) {
    return null;
  }
  return riskAmount / (initialStopDistance * quoteToUsd);
};

const calculateFromExtremes = (trade, lowPrice, highPrice, asOf, quote) => {
  const entry = numberOrNull(trade?.entryPrice);
  const direction = String(
    trade?.tradeDirection ?? trade?.tradedirection ?? "",
  )
    .trim()
    .toLowerCase();
  if (
    entry === null ||
    entry <= 0 ||
    !["long", "buy", "short", "sell"].includes(direction) ||
    !Number.isFinite(lowPrice) ||
    !Number.isFinite(highPrice)
  ) {
    return null;
  }

  const isShort = direction === "short" || direction === "sell";
  const maxFavorablePrice = isShort
    ? Math.min(entry, lowPrice)
    : Math.max(entry, highPrice);
  const maxAdversePrice = isShort
    ? Math.max(entry, highPrice)
    : Math.min(entry, lowPrice);
  const favorableDelta = Math.abs(maxFavorablePrice - entry);
  const adverseDelta = Math.abs(maxAdversePrice - entry);
  const pipSize = isForex(trade) ? getPipSize(trade) : null;
  const unit = pipSize ? "pips" : "points";
  const quoteToUsd = numberOrNull(quote?.quoteToUsd);
  const initialStop = numberOrNull(
    trade?.initialStoplossPrice ?? trade?.stoplossPrice,
  );
  const isValidInitialStop = initialStop !== null &&
    initialStop > 0 &&
    (isShort ? initialStop > entry : initialStop < entry);
  const initialStopDistance = isValidInitialStop
    ? Math.abs(entry - initialStop)
    : 0;
  const size = getPositionSize(trade, quoteToUsd, initialStopDistance);
  const exits = Array.isArray(trade?.exitedPrice) ? trade.exitedPrice : [];
  const exitedPercent = exits.reduce(
    (total, exit) => total + (numberOrNull(exit?.volume) ?? NaN),
    0,
  );
  const remainingFraction =
    Number.isFinite(exitedPercent) && exitedPercent >= 0 && exitedPercent <= 100
      ? (100 - exitedPercent) / 100
      : null;
  const pnlAvailable =
    quoteToUsd !== null &&
    quoteToUsd > 0 &&
    size !== null &&
    size > 0 &&
    remainingFraction !== null;
  const favorablePnl = pnlAvailable
    ? favorableDelta * size * quoteToUsd * remainingFraction
    : null;
  const adversePnl = pnlAvailable
    ? -adverseDelta * size * quoteToUsd * remainingFraction
    : null;
  return {
    maxFavorablePrice,
    maxAdversePrice,
    mfePoints: pipSize ? null : favorableDelta,
    maePoints: pipSize ? null : adverseDelta,
    mfePips: pipSize
      ? Number((favorableDelta / pipSize).toFixed(4))
      : null,
    maePips: pipSize ? Number((adverseDelta / pipSize).toFixed(4)) : null,
    mfeR:
      initialStopDistance > 0
        ? Number((favorableDelta / initialStopDistance).toFixed(4))
        : null,
    maeR:
      initialStopDistance > 0
        ? Number((-adverseDelta / initialStopDistance).toFixed(4))
        : null,
    mfePnl:
      favorablePnl === null ? null : Number(favorablePnl.toFixed(2)),
    maePnl: adversePnl === null ? null : Number(adversePnl.toFixed(2)),
    unit,
    currency: pnlAvailable ? "USD" : null,
    asOf: new Date(asOf),
  };
};

const calculateTradeExcursion = (trade, quote, previous, now = Date.now()) => {
  const price = numberOrNull(quote?.price);
  const asOf = timestampOrNull(quote?.asOf);
  const maxAge = numberOrNull(quote?.maxAgeSeconds);
  const entryTime = timestampOrNull(trade?.entryTime ?? trade?.dateTime);
  const exitTime = timestampOrNull(trade?.exitTime);
  if (
    quote?.available !== true ||
    price === null ||
    price <= 0 ||
    asOf === null ||
    maxAge === null ||
    maxAge <= 0 ||
    asOf > now + 60_000 ||
    now - asOf > Math.min(maxAge, 120) * 1000 ||
    (entryTime !== null && asOf < entryTime) ||
    (exitTime !== null && asOf > exitTime)
  ) {
    return null;
  }

  const entry = numberOrNull(trade?.entryPrice);
  if (entry === null || entry <= 0) return null;
  const intervalSeconds = numberOrNull(quote?.candleIntervalSeconds);
  const intervalMs =
    intervalSeconds !== null && intervalSeconds > 0
      ? intervalSeconds * 1000
      : null;
  const previousCandleAsOf = timestampOrNull(previous?.candleAsOf);
  const previousFavorable = numberOrNull(previous?.maxFavorablePrice);
  const previousAdverse = numberOrNull(previous?.maxAdversePrice);
  const direction = String(
    trade?.tradeDirection ?? trade?.tradedirection ?? "",
  )
    .trim()
    .toLowerCase();
  const isShort = direction === "short" || direction === "sell";
  const candleLows = [];
  const candleHighs = [];
  let latestProcessedCandleEnd = previousCandleAsOf;
  if (intervalMs !== null && Array.isArray(quote?.candles)) {
    for (const candle of quote.candles) {
      const candleTime = timestampOrNull(candle?.time);
      const low = numberOrNull(candle?.low);
      const high = numberOrNull(candle?.high);
      if (
        candleTime === null ||
        low === null ||
        high === null ||
        low <= 0 ||
        high < low
      ) {
        continue;
      }
      const candleEnd = candleTime + intervalMs;
      if (
        candleEnd > asOf ||
        (entryTime !== null && candleTime < entryTime) ||
        (exitTime !== null && candleEnd > exitTime)
      ) {
        if (
          entryTime !== null &&
          candleTime < entryTime &&
          candleEnd <= asOf &&
          (latestProcessedCandleEnd === null ||
            candleEnd > latestProcessedCandleEnd)
        ) {
          latestProcessedCandleEnd = candleEnd;
        }
        continue;
      }
      if (
        previousCandleAsOf !== null &&
        candleTime < previousCandleAsOf
      ) {
        continue;
      }
      candleLows.push(low);
      candleHighs.push(high);
      if (
        latestProcessedCandleEnd === null ||
        candleEnd > latestProcessedCandleEnd
      ) {
        latestProcessedCandleEnd = candleEnd;
      }
    }
  }
  const lowPrice = Math.min(
    entry,
    price,
    previousFavorable ?? entry,
    previousAdverse ?? entry,
    ...candleLows,
  );
  const highPrice = Math.max(
    entry,
    price,
    previousFavorable ?? entry,
    previousAdverse ?? entry,
    ...candleHighs,
  );
  const record = calculateFromExtremes(trade, lowPrice, highPrice, asOf, quote);
  if (!record) return null;
  if (previousFavorable !== null) {
    record.maxFavorablePrice = isShort
      ? Math.min(record.maxFavorablePrice, previousFavorable)
      : Math.max(record.maxFavorablePrice, previousFavorable);
  }
  if (previousAdverse !== null) {
    record.maxAdversePrice = isShort
      ? Math.max(record.maxAdversePrice, previousAdverse)
      : Math.min(record.maxAdversePrice, previousAdverse);
  }
  const mergedLow = Math.min(
    entry,
    record.maxFavorablePrice,
    record.maxAdversePrice,
  );
  const mergedHigh = Math.max(
    entry,
    record.maxFavorablePrice,
    record.maxAdversePrice,
  );
  const merged = calculateFromExtremes(
    trade,
    mergedLow,
    mergedHigh,
    asOf,
    quote,
  );
  if (!merged) return null;

  if (previous?.mfePnl != null && Number.isFinite(Number(previous.mfePnl))) {
    if (merged.mfePnl === null || Number(previous.mfePnl) > merged.mfePnl) {
      merged.mfePnl = Number(previous.mfePnl);
      merged.currency = previous.currency || merged.currency;
    }
  }
  if (previous?.maePnl != null && Number.isFinite(Number(previous.maePnl))) {
    if (merged.maePnl === null || Number(previous.maePnl) < merged.maePnl) {
      merged.maePnl = Number(previous.maePnl);
      merged.currency = previous.currency || merged.currency;
    }
  }
  if (latestProcessedCandleEnd !== null) {
    merged.candleAsOf = new Date(latestProcessedCandleEnd);
  } else if (previousCandleAsOf !== null) {
    merged.candleAsOf = new Date(previousCandleAsOf);
  } else {
    merged.candleAsOf = null;
  }
  merged.candleIntervalSeconds =
    intervalSeconds ?? numberOrNull(previous?.candleIntervalSeconds);
  return merged;
};

module.exports = { calculateTradeExcursion };
