const express = require("express");
const mongoose = require("mongoose");
const { marketPriceService } = require("../services/market-price-service");
const authMiddleware = require("../middleware/auth-middleware");
const Trade = require("../models/trade-model");
const { calculateTradeExcursion } = require("../services/trade-excursion-service");

const router = express.Router();

const isFiniteNumber = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric);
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

const instrumentKey = (instrument) =>
  `${String(instrument?.marketType || "").trim().toLowerCase()}|${String(
    instrument?.symbol || "",
  )
    .trim()
    .toUpperCase()}`;

const persistExcursions = async (references, userId, prices) => {
  const uniqueReferences = [
    ...new Map(
      references.map((reference) => [reference.tradeId, reference]),
    ).values(),
  ];
  if (
    uniqueReferences.length > 500 ||
    uniqueReferences.some(({ tradeId }) => !mongoose.Types.ObjectId.isValid(tradeId))
  ) {
    const error = new Error("Invalid trade references");
    error.status = 400;
    throw error;
  }

  const tradeQuery = {
    _id: { $in: uniqueReferences.map(({ tradeId }) => tradeId) },
    userId,
    tradeStatus: "live",
    deleted: { $ne: true },
  };
  const trades = await Trade.find(tradeQuery).lean();
  const quotesByInstrument = new Map(
    prices.map((quote) => [instrumentKey(quote), quote]),
  );
  const tradesByInstrument = new Map();
  for (const trade of trades) {
    const key = instrumentKey(trade);
    if (!tradesByInstrument.has(key)) tradesByInstrument.set(key, []);
    tradesByInstrument.get(key).push(trade);
  }
  const candlesByTrade = new Map();
  for (const [key, instrumentTrades] of tradesByInstrument) {
    const quote = quotesByInstrument.get(key);
    if (
      quote?.available !== true ||
      typeof marketPriceService.getExcursionCandles !== "function"
    ) {
      continue;
    }
    const startTimes = instrumentTrades
      .map(
        (trade) =>
          timestampOrNull(trade.excursions?.candleAsOf) ??
          timestampOrNull(trade.entryTime ?? trade.dateTime),
      )
      .filter((timestamp) => timestamp !== null);
    const endTime = timestampOrNull(quote.asOf);
    if (!startTimes.length || endTime === null) continue;
    const candlePollIsDue = instrumentTrades.some((trade) => {
      const intervalSeconds = Number(
        trade.excursions?.candleIntervalSeconds,
      );
      if (!Number.isFinite(intervalSeconds) || intervalSeconds <= 0) {
        return true;
      }
      const cursor =
        timestampOrNull(trade.excursions?.candleAsOf) ??
        timestampOrNull(trade.entryTime ?? trade.dateTime);
      if (cursor === null) return true;
      const intervalMs = intervalSeconds * 1000;
      const nextCompleteCandleEnd =
        (Math.floor(cursor / intervalMs) + 1) * intervalMs;
      return endTime >= nextCompleteCandleEnd;
    });
    if (!candlePollIsDue) continue;

    try {
      const history = await marketPriceService.getExcursionCandles(
        instrumentTrades[0],
        Math.min(...startTimes),
        endTime,
      );
      if (history?.available === true) {
        for (const trade of instrumentTrades) {
          candlesByTrade.set(String(trade._id), history);
        }
      }
    } catch (error) {
      console.warn(
        `Excursion candle lookup failed for ${instrumentTrades[0].symbol}:`,
        error.message,
      );
    }
  }

  for (const trade of trades) {
    const quote = quotesByInstrument.get(instrumentKey(trade));
    if (quote?.available !== true) continue;
    const history = candlesByTrade.get(String(trade._id));
    const trackingQuote = history
      ? {
          ...quote,
          candles: history.candles,
          candleIntervalSeconds: history.intervalSeconds,
        }
      : quote;

    let current = trade;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const existing = current.excursions || null;
      const next = calculateTradeExcursion(current, trackingQuote, existing);
      if (!next) break;
      const previousAsOf = existing?.asOf ?? null;
      const previousCandleAsOf = timestampOrNull(existing?.candleAsOf);
      const nextCandleAsOf = timestampOrNull(next.candleAsOf);
      const candleAdvanced =
        nextCandleAsOf !== null &&
        (previousCandleAsOf === null ||
          nextCandleAsOf > previousCandleAsOf);
      const changedFields = [
        "maxFavorablePrice",
        "maxAdversePrice",
        "mfePoints",
        "maePoints",
        "mfePips",
        "maePips",
        "mfeR",
        "maeR",
        "mfePnl",
        "maePnl",
        "candleIntervalSeconds",
      ];
      const changed = changedFields.some(
        (field) => (next[field] ?? null) !== (existing?.[field] ?? null),
      ) || candleAdvanced;
      if (!changed) break;
      if (previousAsOf) {
        const nextAsOf = new Date(next.asOf).getTime();
        const previousAsOfMs = new Date(previousAsOf).getTime();
        if (nextAsOf < previousAsOfMs) next.asOf = new Date(previousAsOfMs);
      }
      const saved = await Trade.findOneAndUpdate(
        {
          _id: current._id,
          userId,
          accountId: current.accountId,
          tradeStatus: "live",
          deleted: { $ne: true },
          "excursions.asOf": previousAsOf,
        },
        { $set: { excursions: next } },
        { new: true },
      )
        .select("_id")
        .lean();
      if (saved) break;

      current = await Trade.findOne({
        _id: current._id,
        userId,
        accountId: current.accountId,
        tradeStatus: "live",
        deleted: { $ne: true },
      }).lean();
      if (!current) break;
    }
  }

  const persisted = await Trade.find({
    _id: { $in: uniqueReferences.map(({ tradeId }) => tradeId) },
    userId,
    deleted: { $ne: true },
  })
    .select("_id excursions")
    .lean();
  return persisted.map((trade) => ({
    tradeId: String(trade._id),
    excursion: trade.excursions || null,
  }));
};

router.post(
  "/prices",
  (req, res, next) => {
    if (Array.isArray(req.body?.trades) && req.body.trades.length > 0) {
      return authMiddleware(req, res, next);
    }
    return next();
  },
  async (req, res, next) => {
    try {
      const instruments = req.body?.instruments;
      if (
        !Array.isArray(instruments) ||
        instruments.length === 0 ||
        instruments.length > 25
      ) {
        return res.status(400).json({
          message: "Provide between 1 and 25 instruments",
        });
      }

      const prices = await marketPriceService.getPrices(instruments);
      const tradeReferences = Array.isArray(req.body?.trades)
        ? req.body.trades.map((reference) => ({
            tradeId: String(reference?.tradeId ?? ""),
          }))
        : [];
      const excursions = tradeReferences.length
        ? await persistExcursions(
            tradeReferences,
            req.user?.id || req.user?._id,
            prices,
          )
        : [];

      return res.json({ prices, excursions });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      return next(error);
    }
  },
);

router.get("/binance/klines", async (req, res, next) => {
  try {
    const { symbol, interval, startTime, endTime, limit } = req.query;

    if (!symbol || !interval) {
      return res.status(400).json({
        message: "symbol and interval are required",
      });
    }

    if (!isFiniteNumber(startTime) || !isFiniteNumber(endTime)) {
      return res.status(400).json({
        message: "startTime and endTime must be valid timestamps",
      });
    }

    const candles = await marketPriceService.fetchBinanceCandles({
      symbol,
      interval,
      startTime,
      endTime,
      limit,
    });
    return res.json({ candles });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ message: error.message });
    }
    return next(error);
  }
});

router.get("/yahoo/chart", async (req, res, next) => {
  try {
    const { symbol, interval, period1, period2 } = req.query;

    if (!symbol || !interval) {
      return res.status(400).json({
        message: "symbol and interval are required",
      });
    }

    if (!isFiniteNumber(period1) || !isFiniteNumber(period2)) {
      return res.status(400).json({
        message: "period1 and period2 must be valid timestamps",
      });
    }

    const result = await marketPriceService.fetchYahooCandles({
      symbol,
      interval,
      startTime: Number(period1) * 1000,
      endTime: Number(period2) * 1000,
    });
    return res.json({
      candles: result.candles,
      currency: result.currency,
    });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ message: error.message });
    }
    return next(error);
  }
});

module.exports = router;
