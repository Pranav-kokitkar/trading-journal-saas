const toFiniteNumber = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const hasFullActualExit = (trade) => {
  const status = String(trade?.tradeStatus || "").trim().toLowerCase();
  if (!["closed", "exited"].includes(status)) return false;

  const exits = Array.isArray(trade?.exitedPrice) ? trade.exitedPrice : [];
  if (
    exits.length === 0 ||
    exits.some((exit) => {
      const price = toFiniteNumber(exit?.price);
      return price === null || price <= 0;
    })
  ) {
    return false;
  }

  const volumes = exits.map((exit) => toFiniteNumber(exit?.volume));
  if (volumes.some((volume) => volume !== null && volume < 0)) return false;
  const totalVolume = volumes.reduce((sum, volume) => sum + (volume || 0), 0);
  return totalVolume === 0 || Math.abs(totalVolume - 100) < 0.0001;
};

export const calculateBalanceAfterTrade = ({
  trade,
  currentBalance,
  realizedPnl,
  isCapitalTrade,
}) => {
  const balance = toFiniteNumber(currentBalance) ?? 0;
  if (!isCapitalTrade || !hasFullActualExit(trade)) return balance;

  const pnl = toFiniteNumber(realizedPnl) ?? 0;
  return Number((balance + pnl).toFixed(2));
};

export const getRecordedBalanceAfterTrade = (trade) => {
  if (!hasFullActualExit(trade)) return null;
  return toFiniteNumber(trade?.balanceAfterTrade);
};
