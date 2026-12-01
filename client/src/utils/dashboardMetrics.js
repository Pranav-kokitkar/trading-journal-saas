import { calculateExcursionRValues } from "./unrealizedMetrics.js";

const toFiniteNumber = (value) => {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const isCapitalTrade = (trade) => {
  const mode = String(
    trade?.tradeMode || trade?.tradeType || trade?.trade_type || "",
  )
    .trim()
    .toLowerCase();
  return mode !== "backtest";
};

export const buildKeyInsights = (trades = []) => {
  const groups = new Map();
  (Array.isArray(trades) ? trades : []).forEach((trade) => {
    if (!isCapitalTrade(trade)) return;
    const pair = String(trade?.symbol || "").trim() || "Unknown Pair";
    const rawSession = String(trade?.session || "").trim();
    const session = rawSession
      ? rawSession
          .split(" ")
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
          .join(" ")
      : "Unknown Session";
    const rawDirection = String(
      trade?.tradeDirection || trade?.tradedirection || "",
    ).toLowerCase();
    const direction =
      rawDirection === "buy" || rawDirection === "long"
        ? "Long"
        : rawDirection === "sell" || rawDirection === "short"
          ? "Short"
          : "Unknown";
    const key = `${pair}__${session}__${direction}`;
    if (!groups.has(key)) {
      groups.set(key, { pair, session, direction, total: 0, wins: 0, totalPnL: 0 });
    }

    const group = groups.get(key);
    const result = String(trade?.tradeResult || "").toLowerCase();
    const pnl = toFiniteNumber(trade?.pnl);
    const outcome =
      result === "win"
        ? "win"
        : result === "loss"
          ? "loss"
          : pnl > 0
            ? "win"
            : pnl < 0
              ? "loss"
              : "breakeven";
    group.total += 1;
    if (outcome === "win") group.wins += 1;
    if (pnl !== null) group.totalPnL += pnl;
  });

  const ranked = Array.from(groups.values())
    .filter((group) => group.total >= 5)
    .map((group) => ({
      ...group,
      winRate: (group.wins / group.total) * 100,
    }));
  if (ranked.length < 2) return { weakest: null, strongest: null };

  return {
    weakest: [...ranked].sort(
      (a, b) => a.winRate - b.winRate || a.totalPnL - b.totalPnL,
    )[0],
    strongest: [...ranked].sort(
      (a, b) => b.winRate - a.winRate || b.totalPnL - a.totalPnL,
    )[0],
  };
};

export const getDashboardTradeId = (trade) =>
  trade?._id ?? trade?.id ?? trade?.tradeNumber ?? null;

export const getNextOpenPositionCount = (
  currentCount,
  totalCount,
  batchSize = 4,
) => {
  const current = Number.isFinite(Number(currentCount))
    ? Math.max(0, Number(currentCount))
    : 0;
  const total = Number.isFinite(Number(totalCount))
    ? Math.max(0, Number(totalCount))
    : 0;
  const batch = Number.isFinite(Number(batchSize))
    ? Math.max(1, Number(batchSize))
    : 4;
  return Math.min(current + batch, total);
};

export const resolveLivePriceDisplay = (
  quote,
  currentPrice,
  now = Date.now(),
) => {
  const freshPrice = toFiniteNumber(currentPrice);
  const marketState = String(quote?.marketState || "").toUpperCase();
  if (freshPrice !== null) {
    return {
      status: marketState === "CLOSED" ? "market-closed" : "fresh",
      price: freshPrice,
      asOf: toFiniteNumber(quote?.asOf),
    };
  }

  if (marketState === "CLOSED") {
    const lastPrice = toFiniteNumber(
      quote?.available === true ? quote.price : quote.lastPrice,
    );
    const lastAsOf = toFiniteNumber(
      quote?.available === true ? quote.asOf : quote.lastAsOf,
    );
    if (
      lastPrice !== null &&
      lastPrice > 0 &&
      lastAsOf !== null &&
      lastAsOf <= now + 60_000
    ) {
      return { status: "market-closed", price: lastPrice, asOf: lastAsOf };
    }
  }

  return { status: "unavailable", price: null, asOf: null };
};

export const getValidExcursionRValues = (
  trade,
  excursion = trade?.excursions,
) => {
  const values = calculateExcursionRValues(trade, excursion);
  const mfeR = toFiniteNumber(values.mfeR);
  const maeR = toFiniteNumber(values.maeR);
  return {
    mfeR: mfeR !== null && mfeR >= 0 ? mfeR : null,
    maeR: maeR !== null && maeR <= 0 ? maeR : null,
  };
};

export const summarizeLiveTrades = (trades = [], metrics = {}) => {
  const openTrades = (Array.isArray(trades) ? trades : []).filter(
    (trade) =>
      String(trade?.tradeStatus || "").trim().toLowerCase() === "live" &&
      isCapitalTrade(trade),
  );
  const tradeMetrics = openTrades.map((trade) => {
    const id = getDashboardTradeId(trade);
    return {
      trade,
      metrics: id == null ? null : metrics[String(id)] || null,
    };
  });
  const pnlValues = tradeMetrics
    .map(({ metrics: item }) => toFiniteNumber(item?.pnl))
    .filter((value) => value !== null);
  const pricedPositions = tradeMetrics.filter(
    ({ metrics: item }) => toFiniteNumber(item?.currentPrice) !== null,
  ).length;
  const rValues = tradeMetrics
    .map(({ metrics: item }) => toFiniteNumber(item?.r))
    .filter((value) => value !== null);
  const mfeRValues = tradeMetrics
    .map(({ trade, metrics: item }) =>
      getValidExcursionRValues(trade, item?.excursion ?? trade?.excursions).mfeR,
    )
    .filter((value) => value !== null);
  const maeRValues = tradeMetrics
    .map(({ trade, metrics: item }) =>
      getValidExcursionRValues(trade, item?.excursion ?? trade?.excursions).maeR,
    )
    .filter((value) => value !== null);

  return {
    openPositions: openTrades.length,
    pricedPositions,
    pnlSamples: pnlValues.length,
    rSamples: rValues.length,
    pnlCoverage:
      openTrades.length > 0 && pnlValues.length < openTrades.length
        ? `P&L available for ${pnlValues.length} of ${openTrades.length} positions`
        : null,
    totalUnrealizedPnl:
      pnlValues.length > 0
        ? Number(pnlValues.reduce((sum, value) => sum + value, 0).toFixed(2))
        : null,
    averageUnrealizedR:
      rValues.length > 0
        ? Number(
            (rValues.reduce((sum, value) => sum + value, 0) / rValues.length).toFixed(2),
          )
        : null,
    averageMfeR:
      mfeRValues.length > 0
        ? Number(
            (
              mfeRValues.reduce((sum, value) => sum + value, 0) /
              mfeRValues.length
            ).toFixed(2),
          )
        : null,
    averageMaeR:
      maeRValues.length > 0
        ? Number(
            (
              maeRValues.reduce((sum, value) => sum + value, 0) /
              maeRValues.length
            ).toFixed(2),
          )
        : null,
  };
};

export const calculateTradeExcursionAnalytics = (
  trades = [],
  historicalExcursions = {},
) => {
  const mfeRValues = [];
  const maeRValues = [];
  const capturedPercentages = [];

  (Array.isArray(trades) ? trades : []).forEach((trade) => {
    const status = String(trade?.tradeStatus || "").trim().toLowerCase();
    if (!["closed", "exited"].includes(status) || !isCapitalTrade(trade)) {
      return;
    }

    const storedValues = getValidExcursionRValues(trade);
    const tradeId = getDashboardTradeId(trade);
    const historicalValues =
      tradeId == null
        ? { mfeR: null, maeR: null }
        : getValidExcursionRValues(
            trade,
            historicalExcursions?.[String(tradeId)] ?? null,
          );
    const mfeR = storedValues.mfeR ?? historicalValues.mfeR;
    const maeR = storedValues.maeR ?? historicalValues.maeR;
    const realizedR = toFiniteNumber(trade?.rr);
    if (mfeR !== null) mfeRValues.push(mfeR);
    if (maeR !== null) maeRValues.push(maeR);
    if (mfeR !== null && mfeR > 0 && realizedR !== null) {
      capturedPercentages.push((realizedR / mfeR) * 100);
    }
  });

  const average = (values) =>
    values.length > 0
      ? Number(
          (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2),
        )
      : null;

  return {
    averageMfeR: average(mfeRValues),
    averageMaeR: average(maeRValues),
    averageMfeCapturedPercent: average(capturedPercentages),
    mfeSamples: mfeRValues.length,
    maeSamples: maeRValues.length,
    capturedSamples: capturedPercentages.length,
  };
};
