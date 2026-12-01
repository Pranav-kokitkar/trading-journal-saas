const toNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const getTradeCosts = (trade) => ({
  slippage: Math.max(0, toNumber(trade?.slippage ?? trade?.slippageCost)),
  commission: Math.max(0, toNumber(trade?.commission ?? trade?.commissionCost)),
});

const roundCurrency = (value) => Number(Number(value).toFixed(2));

export const calculateTradeOnExit = ({
  trade,
  exitLevels,
  accountBalance = 10000,
}) => {
  if (!trade) return null;

  // Build a normalized updated trade
  const updatedTrade = {
    ...trade,
    tradeStatus: "exited",
    exitedPrice: exitLevels,
  };

  const entry = Number(updatedTrade.entryPrice) || 0;
  const stoploss = Number(updatedTrade.stoplossPrice) || 0;
  const takeprofit = Number(updatedTrade.takeProfitPrice) || 0;

  // Normalize direction: accept both tradeDirection and tradedirection
  const tradedirection = (
    (updatedTrade.tradeDirection ?? updatedTrade.tradedirection) ||
    ""
  )
    .toString()
    .toLowerCase()
    .trim();

  const riskAmount = Number(updatedTrade.riskAmount) || 0;
  const riskType = updatedTrade.riskType || "dollar";
  const marketType = (updatedTrade.marketType || "").toString().toLowerCase();
  const priceDiff = Math.abs(entry - stoploss);

  const getActualRisk = () => {
    if (riskType === "percent") {
      return (riskAmount / 100) * accountBalance;
    }

    if (riskType === "lots") {
      if (marketType !== "forex" || priceDiff <= 0) return 0;
      const FOREX_STANDARD_LOT_UNITS = 100000;
      return riskAmount * FOREX_STANDARD_LOT_UNITS * priceDiff;
    }

    return riskAmount;
  };

  // Actual Risk
  const actualRisk = getActualRisk();

  // ===== RR Calculation (weighted exit) =====
  let rr = 0;
  if (
    tradedirection &&
    entry &&
    stoploss &&
    Array.isArray(exitLevels) &&
    exitLevels.length > 0
  ) {
    let weightedExit = 0;
    let totalVolume = 0;

    exitLevels.forEach((lvl) => {
      const price = Number(lvl.price) || 0;
      const volumePercent = Number(lvl.volume) || 0;
      weightedExit += price * volumePercent;
      totalVolume += volumePercent;
    });

    weightedExit = totalVolume ? weightedExit / totalVolume : takeprofit;

    // avoid division by zero
    const denomShort = Number(stoploss) - Number(entry);
    const denomLong = Number(entry) - Number(stoploss);

    if (tradedirection === "short" || tradedirection === "sell") {
      rr = denomShort !== 0 ? (entry - weightedExit) / denomShort : 0;
    } else {
      rr = denomLong !== 0 ? (weightedExit - entry) / denomLong : 0;
    }

    rr = parseFloat(rr.toFixed(2));
  }

  // Risk Amount
  const riskamount = priceDiff > 0 ? parseFloat(actualRisk.toFixed(2)) : 0;

  // PnL Calculation (volume-aware)
  let grossPnl = 0;
  if (priceDiff > 0) {
    exitLevels.forEach((lvl) => {
      const exitPrice = Number(lvl.price);
      const volumePercent = Number(lvl.volume) / 100;
      const rewardDiff =
        tradedirection === "short" || tradedirection === "sell"
          ? entry - exitPrice
          : exitPrice - entry;
      const positionSize = actualRisk / priceDiff;
      grossPnl += rewardDiff * positionSize * volumePercent;
    });
  } else {
    grossPnl = 0;
  }

  // ✅ CRITICAL FIX: Cap PnL to reasonable limits (max 100x risk)
  const maxPnL = Math.abs(actualRisk) * 100;
  if (Math.abs(grossPnl) > maxPnL) {
    console.warn(
      `⚠️ PnL capped: ${grossPnl} → ${grossPnl > 0 ? maxPnL : -maxPnL}. Check Entry/SL/TP values.`,
    );
    grossPnl = grossPnl > 0 ? maxPnL : -maxPnL;
  }

  const { slippage, commission } = getTradeCosts(updatedTrade);
  const executionCost = slippage + commission;
  let netPnl = grossPnl - executionCost;

  // cap extreme loss
  if (netPnl < 0 && Math.abs(netPnl) > accountBalance) netPnl = -accountBalance;
  grossPnl = roundCurrency(grossPnl);
  netPnl = roundCurrency(netPnl);

  // Set tradeResult for performance calculation
  const tradeResult = netPnl > 0 ? "win" : netPnl < 0 ? "loss" : "breakeven";

  // Update balance after this trade
  const balanceAfterTrade = roundCurrency(accountBalance + netPnl);

  return {
    ...updatedTrade,
    rr,
    riskamount,
    grossPnl,
    executionCost,
    pnl: netPnl,
    netPnl,
    tradeResult,
    balanceAfterTrade,
  };
};
export const calculateTradeValues = ({ trade, accountBalance }) => {
  const entry = Number(trade.entryPrice) || 0;
  const stoploss = Number(trade.stoplossPrice) || 0;
  const takeprofit = Number(trade.takeProfitPrice) || 0;

  // Normalize direction (both field names)
  const tradedirection = ((trade.tradeDirection ?? trade.tradedirection) || "")
    .toString()
    .toLowerCase()
    .trim();

  const marketType = (trade.marketType || "").toString().toLowerCase();
  const riskAmount = Number(trade.riskAmount) || 0;
  const tradeStatus = trade.tradeStatus || "";
  const tradeMode = (
    trade.tradeMode ||
    trade.tradeType ||
    trade.trade_type ||
    ""
  )
    .toString()
    .toLowerCase()
    .trim();
  const isSimulationTrade =
    tradeStatus === "missed" || tradeMode === "backtest";
  const symbol = (trade.symbol || "").toString().toUpperCase();
  const riskType = trade.riskType || "dollar";
  const priceDiff = Math.abs(entry - stoploss);

  // ✅ CRITICAL FIX: Validate SL/TP logic for direction
  let slTpWarning = "";
  if (entry && stoploss && tradedirection) {
    if (tradedirection === "buy" || tradedirection === "long") {
      if (stoploss >= entry) {
        slTpWarning = "⚠️ LONG trade: Stop Loss must be BELOW Entry price.";
      }
      if (takeprofit && takeprofit <= entry) {
        slTpWarning = slTpWarning
          ? slTpWarning + " TP must be ABOVE Entry."
          : "⚠️ LONG trade: Take Profit must be ABOVE Entry price.";
      }
    } else if (tradedirection === "sell" || tradedirection === "short") {
      if (stoploss <= entry) {
        slTpWarning = "⚠️ SHORT trade: Stop Loss must be ABOVE Entry price.";
      }
      if (takeprofit && takeprofit >= entry) {
        slTpWarning = slTpWarning
          ? slTpWarning + " TP must be BELOW Entry."
          : "⚠️ SHORT trade: Take Profit must be BELOW Entry price.";
      }
    }
  }

  const requiredFields = {
    entry,
    stoploss,
    tradedirection,
    marketType,
    riskAmount,
    tradeStatus,
  };

  const missingFields = Object.entries(requiredFields)
    .filter(([_, val]) => !val)
    .map(([key]) => key);

  const generalError = missingFields.length
    ? "Fill all above details to see the results."
    : "";

  // ===== RR calculation (only for exited trades) =====
  let rr = 0;
  let rrError = "";

  if (
    !missingFields.includes("entry") &&
    !missingFields.includes("stoploss") &&
    !missingFields.includes("tradedirection") &&
    (tradeStatus === "exited" || isSimulationTrade) &&
    (takeprofit || (trade.exitedPrice && trade.exitedPrice.length > 0))
  ) {
    const rrExit =
      trade.exitedPrice?.length > 0
        ? Number(trade.exitedPrice[0].price)
        : takeprofit;

    if (tradedirection === "buy" || tradedirection === "long") {
      rrError =
        entry <= stoploss ? "Entry must be above Stoploss for Buy trades." : "";
      rr = rrError ? 0 : ((rrExit - entry) / (entry - stoploss)).toFixed(2);
    } else if (tradedirection === "sell" || tradedirection === "short") {
      rrError =
        entry >= stoploss
          ? "Entry must be below Stoploss for Sell trades."
          : "";
      rr = rrError ? 0 : ((entry - rrExit) / (stoploss - entry)).toFixed(2);
    } else rrError = "Unknown trade direction.";
  }

  // ===== Adjust risk amount based on $ / % =====
  let actualRisk = Number(riskAmount);
  let riskTypeError = "";

  if (riskType === "percent" && accountBalance) {
    actualRisk = (riskAmount / 100) * accountBalance;
  } else if (riskType === "lots") {
    if (marketType !== "forex") {
      riskTypeError = "Lots risk type is only supported for Forex trades.";
      actualRisk = 0;
    } else if (priceDiff > 0) {
      const FOREX_STANDARD_LOT_UNITS = 100000;
      actualRisk = riskAmount * FOREX_STANDARD_LOT_UNITS * priceDiff;
    } else {
      actualRisk = 0;
    }
  }

  // ===== Potential Loss =====
  let riskamount = "-";
  let lossError = "";
  let lossWarning = "";

  if (
    !missingFields.includes("entry") &&
    !missingFields.includes("stoploss") &&
    !missingFields.includes("riskAmount") &&
    marketType
  ) {
    const priceDiff = Math.abs(entry - stoploss);
    let calculatedLoss = actualRisk;

    if (marketType === "forex") {
      const pipSize = symbol.includes("JPY") ? 0.01 : 0.0001;
      const pips = priceDiff / pipSize;
      if (pips <= 0) lossError = "Invalid Entry/Stoploss for Forex.";
    }

    if (!lossError && !riskTypeError) {
      if (calculatedLoss > accountBalance) calculatedLoss = accountBalance;
      riskamount = calculatedLoss.toFixed(2);
      if (actualRisk > accountBalance) {
        lossError = `Risk cannot exceed account balance ($${accountBalance}).`;
      } else if (actualRisk > 0.2 * accountBalance) {
        lossWarning = "Warning: Risk exceeds 20% of account balance.";
      }
    } else if (riskTypeError) {
      lossError = riskTypeError;
    }
  } else if (!lossError && !missingFields.includes("marketType")) {
    lossError = "Enter Entry, Stoploss, and Risk Amount.";
  }

  // ===== Potential Profit / PNL =====
  let grossPnl = 0;
  let executionCost = 0;
  let netPnl = 0;
  let profitError = "";

  const { slippage, commission } = getTradeCosts(trade);
  executionCost = slippage + commission;

  const calculatedExitLevels =
    Array.isArray(trade.exitedPrice) && trade.exitedPrice.length > 0
      ? trade.exitedPrice
      : takeprofit
        ? [{ price: takeprofit, volume: 100 }]
        : [];

  if (tradeStatus === "live" && !isSimulationTrade) {
    grossPnl = 0;
    netPnl = -executionCost;
  } else if (calculatedExitLevels.length > 0) {
    const totalVolume = calculatedExitLevels.reduce(
      (sum, lvl) => sum + Number(lvl.volume || 0),
      0,
    );

    if (totalVolume !== 100) {
      profitError = "Total exit volume must equal 100%";
    } else {
      let totalProfit = 0;
      const priceDiff = Math.abs(entry - stoploss);
      if (priceDiff > 0) {
        calculatedExitLevels.forEach((lvl) => {
          const exitPrice = Number(lvl.price);
          const volumePercent = Number(lvl.volume) / 100;
          const rewardDiff =
            tradedirection === "sell" || tradedirection === "short"
              ? entry - exitPrice
              : exitPrice - entry;
          const positionSize = actualRisk / priceDiff;
          totalProfit += rewardDiff * positionSize * volumePercent;
        });
      }

      if (totalProfit < 0 && Math.abs(totalProfit) > accountBalance) {
        grossPnl = -accountBalance;
        profitError = "Loss capped at account balance.";
      } else {
        grossPnl = totalProfit;
        if (totalProfit < 0 && Math.abs(totalProfit) > 0.2 * accountBalance) {
          lossWarning = "Warning: Loss exceeds 20% of account balance.";
        }
      }

      netPnl =
        tradeStatus === "missed" ? grossPnl : grossPnl - executionCost;
    }
  } else {
    profitError = "Exit price required to calculate potential profit.";
  }

  // ✅ CRITICAL FIX: Cap PnL to reasonable limits (max 100x risk)
  const maxPnL = Math.abs(parseFloat(riskamount) || 0) * 100;
  if (Math.abs(netPnl) > maxPnL) {
    console.warn(
      `⚠️ PnL capped: ${netPnl} → ${netPnl > 0 ? maxPnL : -maxPnL}. Check Entry/SL/TP values.`,
    );
    netPnl = netPnl > 0 ? maxPnL : -maxPnL;
  }

  if (netPnl < 0 && Math.abs(netPnl) > accountBalance) {
    netPnl = -accountBalance;
  }

  if (tradeStatus === "missed") {
    executionCost = 0;
  }

  return {
    rr: parseFloat(rr) || 0,
    rrError,
    riskamount: tradeStatus === "missed" ? 0 : parseFloat(riskamount) || 0,
    lossError,
    lossWarning: slTpWarning || lossWarning, // ✅ Show SL/TP validation warning
    grossPnl: roundCurrency(grossPnl),
    executionCost: roundCurrency(executionCost),
    pnl: roundCurrency(netPnl),
    netPnl: roundCurrency(netPnl),
    profitError,
    generalError,
  };
};
