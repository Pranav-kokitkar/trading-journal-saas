const isClosedTrade = (trade) =>
  ["closed", "exited"].includes(
    String(trade?.tradeStatus || "").trim().toLowerCase(),
  );

// Equity Curve
export const getEquityCurveData = (trades) => {
  const sortedTrades = (Array.isArray(trades) ? trades : [])
    .filter(isClosedTrade)
    .map((trade, index) => ({ trade, index }))
    .sort((a, b) => {
      const timeA = Date.parse(
        a.trade?.dateTime || a.trade?.entryTime || a.trade?.dateNtime || "",
      );
      const timeB = Date.parse(
        b.trade?.dateTime || b.trade?.entryTime || b.trade?.dateNtime || "",
      );
      if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
        return timeA - timeB;
      }

      const numberA = Number(a.trade?.tradeNumber);
      const numberB = Number(b.trade?.tradeNumber);
      if (Number.isFinite(numberA) && Number.isFinite(numberB) && numberA !== numberB) {
        return numberA - numberB;
      }
      return a.index - b.index;
    });

  const points = sortedTrades.flatMap(({ trade }, index) => {
    const balance = toFiniteNumber(trade?.balanceAfterTrade);
    if (balance === null) return [];
    const storedNumber = toFiniteNumber(trade?.tradeNumber);
    const x = storedNumber ?? index + 1;
    return [{
      x,
      y: balance,
      label: `Trade #${x}`,
      trade,
    }];
  });

  const firstTradeWithPnl = points.find((point) =>
    toFiniteNumber(point.trade?.pnl) !== null,
  );
  if (firstTradeWithPnl) {
    const startingBalance =
      firstTradeWithPnl.y - Number(firstTradeWithPnl.trade.pnl);
    if (Number.isFinite(startingBalance)) {
      points.unshift({
        x: firstTradeWithPnl.x - 1,
        y: startingBalance,
        label: "Starting balance",
      });
    }
  }

  return points;
};

const toFiniteNumber = (value) => {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

export const getPnlChartData = (trades) =>
  (Array.isArray(trades) ? trades : []).flatMap((trade, index) => {
    if (!isClosedTrade(trade)) return [];
    const pnl = toFiniteNumber(trade?.pnl);
    return pnl === null ? [] : [{ tradeNumber: index + 1, pnl }];
  });

export const getPnlDomain = (data) => {
  const values = (Array.isArray(data) ? data : [])
    .map((item) => toFiniteNumber(item?.pnl))
    .filter((value) => value !== null);
  if (values.length === 0) return [0, 1];

  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const padding = Math.max((maximum - minimum) * 0.1, Math.max(Math.abs(minimum), Math.abs(maximum)) * 0.05, 0.5);
  return [Math.min(0, minimum - padding), Math.max(0, maximum + padding)];
};

export const getPnlExtremes = (data) => {
  const values = (Array.isArray(data) ? data : [])
    .map((item) => toFiniteNumber(item?.pnl))
    .filter((value) => value !== null);
  return values.length === 0
    ? { bestTrade: null, worstTrade: null }
    : { bestTrade: Math.max(...values), worstTrade: Math.min(...values) };
};

// Win vs Loss Pie
export const getWinLossData = (trades) => {
  const wins = trades.filter((t) => t.tradeResult === "win").length;
  const losses = trades.filter((t) => t.tradeResult === "loss").length;
  const breakeven = trades.filter((t) => t.tradeResult === "breakeven").length;

  return [
    { name: "Win", value: wins },
    { name: "Loss", value: losses },
    { name: "Breakeven", value: breakeven },
  ];
};

// Profit/Loss per Trade
export const getPnLPerTrade = (trades) => {
  return trades.map((t) => ({
    x: t.tradeNumber,
    y: parseFloat(t.pnl),
  }));
};

// Risk Amount per Trade
export const getRiskData = (trades) => {
  return trades.map((t) => ({
    x: t.tradeNumber,
    y: parseFloat(t.riskamount),
  }));
};

// Trade Direction Success Rate
export const getDirectionSuccessData = (trades) => {
  const longs = trades.filter((t) => t.tradedirection === "long");
  const shorts = trades.filter((t) => t.tradedirection === "short");

  const longWins = longs.filter((t) => t.tradeResult === "win").length;
  const shortWins = shorts.filter((t) => t.tradeResult === "win").length;

  return [
    { name: "Long", value: longs.length ? (longWins / longs.length) * 100 : 0 },
    {
      name: "Short",
      value: shorts.length ? (shortWins / shorts.length) * 100 : 0,
    },
  ];
};
