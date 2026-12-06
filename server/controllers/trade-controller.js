const mongoose = require("mongoose");
const Trade = require("../models/trade-model");
const RuleEvaluation = require("../models/rule-evaluation-model");
const cloudinary = require("../config/cloudinary");
const { getMaxScreenshots, getMaxTrades } = require("../config/planLimits");
const { getEffectiveProAccess } = require("../services/pro-access-service");

const clearTradeEvaluations = (trade, userId) => RuleEvaluation.deleteMany({
  userId,
  accountId: trade.accountId,
  tradeId: trade._id,
});

const syncTradeEvaluations = async (trade, userId) => {
  if (!trade) throw new Error("Trade not found while updating compliance evaluations");
  if (trade.deleted) return clearTradeEvaluations(trade, userId);
  const { evaluateTradeCompliance } = require("../services/compliance-service");
  return evaluateTradeCompliance({
    userId,
    tradeId: trade._id,
    accountId: trade.accountId,
  });
};

const parseIncludeImported = (value, defaultValue = true) => {
  if (value === undefined || value === null || value === "")
    return defaultValue;
  if (typeof value === "boolean") return value;

  const normalized = String(value).trim().toLowerCase();
  if (["false", "0", "no", "off"].includes(normalized)) return false;
  if (["true", "1", "yes", "on"].includes(normalized)) return true;
  return defaultValue;
};

const toDate = (value) => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatDurationText = (minutes) => {
  if (!Number.isFinite(minutes) || minutes < 0) return "";
  const totalSeconds = Math.round(minutes * 60);
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${mins}m${secs > 0 ? ` ${secs}s` : ""}`.trim();
  }

  if (mins > 0) {
    return `${mins}m${secs > 0 ? ` ${secs}s` : ""}`.trim();
  }

  return `${secs}s`;
};

const getDurationFields = (entryTime, exitTime) => {
  const startedAt = toDate(entryTime);
  const endedAt = toDate(exitTime);

  if (!startedAt || !endedAt) {
    return {
      durationMinutes: 0,
      durationHours: 0,
      durationText: "",
    };
  }

  const durationMinutes = Math.max(
    0,
    Number(((endedAt.getTime() - startedAt.getTime()) / 60000).toFixed(2)),
  );

  return {
    durationMinutes,
    durationHours: Number((durationMinutes / 60).toFixed(2)),
    durationText: formatDurationText(durationMinutes),
  };
};

const getLatestDate = (items = []) => {
  return items.reduce((latest, item) => {
    const current = toDate(item);
    if (!current) return latest;
    return !latest || current.getTime() > latest.getTime() ? current : latest;
  }, null);
};

const toNonNegativeNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
};

const getTradeResultFromPnl = (value) => {
  const pnlValue = Number(value) || 0;
  if (pnlValue > 0) return "win";
  if (pnlValue < 0) return "loss";
  return "breakeven";
};

const normalizeTradeMode = (value) => {
  const normalizedMode = (value || "").toString().trim().toLowerCase();
  return normalizedMode === "backtest" ? "backtest" : "live";
};

const normalizeTradeGrade = (value) => {
  const normalizedGrade = (value || "").toString().trim().toUpperCase();
  return ["C", "B", "B+", "A", "A+"].includes(normalizedGrade)
    ? normalizedGrade
    : "";
};

const normalizeTradeConfidence = (value) => {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(100, parsed));
};

const roundCurrency = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Number(parsed.toFixed(2)) : 0;
};

const calculateHypotheticalPnl = (trade) => {
  const entry = Number(trade.entryPrice);
  const stoploss = Number(trade.stoplossPrice);
  const direction = String(trade.tradeDirection || "").trim().toLowerCase();
  const exits = Array.isArray(trade.exitedPrice) ? trade.exitedPrice : [];
  if (!Number.isFinite(entry) || !Number.isFinite(stoploss) || exits.length === 0) {
    return null;
  }

  const priceDistance = Math.abs(entry - stoploss);
  if (priceDistance <= 0) return null;

  let positionSize = Number(trade.positionSize);
  if (!Number.isFinite(positionSize) || positionSize <= 0) {
    const riskAmount = Number(trade.riskAmount);
    positionSize =
      Number.isFinite(riskAmount) && riskAmount > 0
        ? riskAmount / priceDistance
        : 0;
  }
  if (positionSize <= 0) return null;

  const totalVolume = exits.reduce(
    (sum, exit) => sum + (Number(exit.volume) || 0),
    0,
  );
  const normalizedVolume = totalVolume > 0 ? totalVolume : 100;
  let pnl = 0;

  for (const exit of exits) {
    const exitPrice = Number(exit.price);
    if (!Number.isFinite(exitPrice)) continue;
    const volume = normalizedVolume === 100
      ? (Number(exit.volume) || 0) / 100
      : (Number(exit.volume) || 0) / normalizedVolume;
    const reward =
      direction === "short" || direction === "sell"
        ? entry - exitPrice
        : exitPrice - entry;
    pnl += reward * positionSize * volume;
  }

  return roundCurrency(pnl);
};

const normalizeTradeResponse = (trade) => {
  if (!trade) return trade;

  const tradeConfidenceValue = normalizeTradeConfidence(
    trade.tradeConfidence ?? trade.confidence,
  );
  const status = String(trade.tradeStatus || "").trim().toLowerCase();
  let normalizedTrade = trade;

  if (status === "missed") {
    const exits = Array.isArray(trade.exitedPrice) ? trade.exitedPrice : [];
    const existingHypotheticalPnl =
      trade.hypotheticalPnl == null ? null : Number(trade.hypotheticalPnl);
    const existingPnl = Number(trade.pnl);
    const derivedPnl =
      Number.isFinite(existingHypotheticalPnl)
        ? existingHypotheticalPnl
        : exits.length > 0
          ? calculateHypotheticalPnl(trade)
          : Number.isFinite(existingPnl) && existingPnl !== 0
            ? existingPnl
            : null;
    normalizedTrade = {
      ...trade,
      pnl: 0,
      slippage: 0,
      commission: 0,
      riskAmount: 0,
      riskPercent: 0,
      hypotheticalPnl: derivedPnl,
      hypotheticalResult:
        derivedPnl == null
          ? "pending"
          : derivedPnl > 0
            ? "win"
            : derivedPnl < 0
              ? "loss"
              : "breakeven",
      pnlReviewRequired:
        exits.length === 0 && Number.isFinite(existingPnl) && existingPnl !== 0
          ? true
          : Boolean(trade.pnlReviewRequired),
      tradeResult: "missed",
    };
  }

  return {
    ...normalizedTrade,
    tradeConfidence: tradeConfidenceValue,
    confidence: tradeConfidenceValue,
    tradeGrade: normalizeTradeGrade(trade.tradeGrade),
  };
};

const normalizeAccountingFields = ({
  tradeStatus,
  pnl,
  slippage,
  commission,
  tradeResult,
}) => {
  const normalizedStatus = (tradeStatus || "").toString().trim().toLowerCase();

  const normalizedPnl = Number(pnl);
  const safePnl = Number.isFinite(normalizedPnl) ? normalizedPnl : 0;

  return {
    pnl: normalizedStatus === "missed" ? 0 : safePnl,
    slippage:
      normalizedStatus === "missed" ? 0 : toNonNegativeNumber(slippage),
    commission:
      normalizedStatus === "missed" ? 0 : toNonNegativeNumber(commission),
    tradeResult:
      normalizedStatus === "missed"
        ? "missed"
        : tradeResult || getTradeResultFromPnl(safePnl),
  };
};

const auditService = require("../services/audit-service");

const AddTrade = async (req, res) => {
  try {
    const userId = req.userID || (req.user && req.user._id);
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const {
      marketType,
      symbol,
      canonicalSymbol,
      providerSymbol,
      dataProvider,
      exchange,
      instrumentName,
      tradeDirection,
      entryPrice,
      stoplossPrice,
      takeProfitPrice,
      exitedPrice,
      exitTimestamps,
      exitTime,
      rr,
      pnl,
      slippage,
      commission,
      tradeResult,
      riskType,
      riskAmount,
      riskPercent,
      balanceAfterTrade,
      tradeNumber,
      dateTime,
      entryTime,
      tradeNotes,
      tradeStatus,
      session,
      accountId,
      tags,
      strategy,
      tradeGrade,
      tradeConfidence,
      confidence,
      tradeMode,
      positionSize,
    } = req.body;

    if (
      !marketType ||
      !symbol ||
      !tradeDirection ||
      entryPrice == null ||
      stoplossPrice == null
    ) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    if (!accountId || !mongoose.Types.ObjectId.isValid(accountId)) {
      return res.status(400).json({ message: "Valid accountId is required" });
    }

    /* ---------------- PARSE exitedPrice ---------------- */
    let parsedExitedPrice = exitedPrice;
    if (typeof parsedExitedPrice === "string") {
      try {
        parsedExitedPrice = JSON.parse(parsedExitedPrice);
      } catch {
        parsedExitedPrice = [];
      }
    }

    let parsedExitTimestamps = exitTimestamps;
    if (typeof parsedExitTimestamps === "string") {
      try {
        parsedExitTimestamps = JSON.parse(parsedExitTimestamps);
      } catch {
        parsedExitTimestamps = [];
      }
    }

    /* ---------------- PARSE tags ---------------- */
    let parsedTags = tags;

    // When using FormData with multer, tags might come as a string or array
    if (typeof parsedTags === "string") {
      try {
        parsedTags = JSON.parse(parsedTags);
      } catch {
        // If it's a single tag ID as string, wrap it in array
        parsedTags = parsedTags ? [parsedTags] : [];
      }
    }

    // Ensure it's an array
    if (!Array.isArray(parsedTags)) {
      parsedTags = parsedTags ? [parsedTags] : [];
    }

    let validTagIds = [];
    if (parsedTags.length > 0) {
      validTagIds = parsedTags.filter(
        (id) => id && mongoose.Types.ObjectId.isValid(id.toString()),
      );
    }

    /* ---------------- PARSE strategy ---------------- */
    let validStrategyId = undefined;

    if (
      strategy &&
      strategy !== "" &&
      strategy !== "null" &&
      strategy !== "undefined"
    ) {
      // Strategy is a single value, not an array
      const strategyId = strategy.toString().trim();
      if (strategyId && mongoose.Types.ObjectId.isValid(strategyId)) {
        validStrategyId = new mongoose.Types.ObjectId(strategyId);
      }
    }

    /* ---------------- FILE HANDLING ---------------- */
    const files = Array.isArray(req.files) ? req.files : [];

    // ✅ PLAN-BASED LIMIT (BACKEND ENFORCEMENT)
    const isPro = await getEffectiveProAccess(req.userID || req.user?._id);

    const maxTrades = getMaxTrades(isPro);
    const savedTradeCount = await Trade.countDocuments({
      userId,
      deleted: { $ne: true },
    });
    if (savedTradeCount >= maxTrades) {
      return res.status(403).json({
        message: `Free plan trade limit (${maxTrades}) reached. Upgrade to Pro to save more trades.`,
        code: "TRADE_LIMIT_REACHED",
      });
    }

    const uploadLimit = getMaxScreenshots(isPro);

    if (files.length > uploadLimit) {
      return res.status(400).json({
        message: `You can upload a maximum of ${uploadLimit} screenshots`,
      });
    }

    const screenshotUrls = [];

    for (const file of files) {
      try {
        const result = await new Promise((resolve, reject) => {
          const uploadStream = cloudinary.uploader.upload_stream(
            { folder: "trading-journal/trades" },
            (error, uploadResult) => {
              if (error) return reject(error);
              resolve(uploadResult);
            },
          );

          uploadStream.end(file.buffer);
        });

        if (result?.secure_url) {
          screenshotUrls.push(result.secure_url);
        }
      } catch (err) {
        console.error("Cloudinary upload error:", err);
      }
    }

    /* ---------------- SAVE TRADE ---------------- */
    const normalizedRiskType = ["dollar", "percent", "lots"].includes(
      (riskType || "").toString().trim().toLowerCase(),
    )
      ? (riskType || "").toString().trim().toLowerCase()
      : "dollar";

    const entryTimestamp = toDate(entryTime || dateTime) || new Date();
    // Prevent front-dated (future) entries
    if (entryTimestamp.getTime() > Date.now()) {
      return res
        .status(400)
        .json({ message: "Entry time cannot be in the future." });
    }
    const normalizedExitTimestamps = Array.isArray(parsedExitTimestamps)
      ? parsedExitTimestamps.map((e, index) => ({
          price: Number(e.price ?? parsedExitedPrice[index]?.price ?? 0),
          volume: Number(e.volume ?? parsedExitedPrice[index]?.volume ?? 0),
          timestamp: toDate(e.timestamp) || entryTimestamp,
        }))
      : [];

    const invalidExitTime = normalizedExitTimestamps.some(
      (exit) => exit.timestamp.getTime() < entryTimestamp.getTime(),
    );
    if (invalidExitTime) {
      return res.status(400).json({
        message: "Exit time cannot be earlier than entry time.",
      });
    }

    const resolvedExitTime =
      toDate(exitTime) ||
      getLatestDate(normalizedExitTimestamps.map((e) => e.timestamp));

    const normalizedTradeStatus = (tradeStatus || "")
      .toString()
      .trim()
      .toLowerCase();
    const normalizedTradeMode = normalizeTradeMode(tradeMode);
    const normalizedAccounting = normalizeAccountingFields({
      tradeStatus: normalizedTradeStatus,
      pnl,
      slippage,
      commission,
      tradeResult,
    });
    const isMissedTrade = normalizedTradeStatus === "missed";
    let hypotheticalPnl = null;
    let hypotheticalResult = "pending";
    let pnlReviewRequired = false;
    let preservedRealizedPnl = null;

    if (isMissedTrade) {
      const incomingPnl = Number(pnl);
      const hasPnl = Number.isFinite(incomingPnl);
      const hasExit = Array.isArray(parsedExitedPrice) && parsedExitedPrice.length > 0;
      const candidateTrade = {
        entryPrice,
        stoplossPrice,
        tradeDirection,
        exitedPrice: parsedExitedPrice,
        riskAmount,
        positionSize,
      };
      const calculatedPnl = calculateHypotheticalPnl(candidateTrade);

      if (hasExit && hasPnl) {
        hypotheticalPnl = roundCurrency(incomingPnl);
        pnlReviewRequired = false;
      } else if (hasExit) {
        hypotheticalPnl = calculatedPnl;
        pnlReviewRequired = calculatedPnl == null;
      } else if (hasPnl) {
        hypotheticalPnl = roundCurrency(incomingPnl);
        pnlReviewRequired = true;
      }

      if (hypotheticalPnl != null) {
        hypotheticalResult =
          hypotheticalPnl > 0
            ? "win"
            : hypotheticalPnl < 0
              ? "loss"
              : "breakeven";
      }
    }

    const tradeToSave = {
      userId,
      accountId: new mongoose.Types.ObjectId(accountId),
      marketType,
      symbol,
      canonicalSymbol: canonicalSymbol || undefined,
      providerSymbol: providerSymbol || undefined,
      dataProvider: dataProvider || undefined,
      exchange: exchange || undefined,
      instrumentName: instrumentName || undefined,
      tradeDirection,
      entryPrice: Number(entryPrice),
      stoplossPrice: Number(stoplossPrice),
      takeProfitPrice:
        takeProfitPrice == null ? undefined : Number(takeProfitPrice),
      riskType: normalizedRiskType,

      exitedPrice: Array.isArray(parsedExitedPrice)
        ? parsedExitedPrice.map((e) => ({
            price: Number(e.price),
            volume: Number(e.volume),
          }))
        : [],

      rr: rr == null ? 0 : Number(rr),
      pnl: normalizedAccounting.pnl,
      hypotheticalPnl,
      hypotheticalResult,
      pnlReviewRequired,
      positionSize:
        positionSize == null || positionSize === ""
          ? null
          : Number(positionSize),
      realizedPnlBeforeMissed: preservedRealizedPnl,
      slippage: normalizedAccounting.slippage,
      commission: normalizedAccounting.commission,
      tradeResult: normalizedAccounting.tradeResult,
      riskAmount: riskAmount == null ? null : Number(riskAmount),
      initialRiskAmount: riskAmount == null ? null : Number(riskAmount),
      initialStoplossPrice: Number(stoplossPrice),
      riskPercent: riskPercent == null ? null : Number(riskPercent),
      tradeMode: normalizedTradeMode,
      balanceAfterTrade:
        balanceAfterTrade == null ? 0 : Number(balanceAfterTrade),
      tradeNumber: tradeNumber == null ? 0 : Number(tradeNumber),

      screenshots: screenshotUrls,

      entryTime: entryTimestamp,
      dateTime: entryTimestamp,
      tradeNotes: tradeNotes || "",
      tradeStatus: normalizedTradeStatus,
      session: (session || "").toString().trim().toLowerCase(),
      tradeGrade: normalizeTradeGrade(tradeGrade),
      tradeConfidence: normalizeTradeConfidence(tradeConfidence ?? confidence),
      confidence: normalizeTradeConfidence(tradeConfidence ?? confidence),
      tags: validTagIds,
      strategy: validStrategyId,
    };

    const enteredAt = tradeToSave.entryTime;
    const exitedAt =
      ["exited", "missed"].includes(tradeToSave.tradeStatus)
        ? resolvedExitTime || entryTimestamp
        : null;
    const durationFields = getDurationFields(enteredAt, exitedAt);

    tradeToSave.exitTime = exitedAt || undefined;
    tradeToSave.durationMinutes = durationFields.durationMinutes;
    tradeToSave.durationHours = durationFields.durationHours;
    tradeToSave.durationText = durationFields.durationText;
    tradeToSave.exitTimestamps =
      ["exited", "missed"].includes(tradeToSave.tradeStatus)
        ? normalizedExitTimestamps.length > 0
          ? normalizedExitTimestamps
          : tradeToSave.exitedPrice.map((lvl) => ({
              price: Number(lvl.price),
              volume: Number(lvl.volume),
              timestamp: exitedAt,
            }))
        : [];

    const savedTrade = await Trade.create(tradeToSave);

    try {
      const { evaluateTradeRules } = require("../services/compliance-service");
      await evaluateTradeRules(savedTrade, userId, savedTrade.accountId);
    } catch (complianceError) {
      console.error("Failed to evaluate trade compliance after create:", complianceError);
    }

    // Write audit log for creation
    try {
      await auditService.log({
        action: "create",
        collection: "trades",
        documentId: savedTrade._id,
        userId,
        before: null,
        after: savedTrade.toObject ? savedTrade.toObject() : savedTrade,
        metadata: { source: req.ip },
      });
    } catch (e) {
      console.error("Failed to write audit log for trade create", e);
    }

    // ✅ CRITICAL FIX: Recalculate account balance after adding trade
    try {
      const {
        recalculateAccountTrades,
      } = require("../services/account-recalculation-service");
      await recalculateAccountTrades({
        userId,
        accountId: new mongoose.Types.ObjectId(accountId),
      });
    } catch (recalcError) {
      console.error(
        "Failed to recalculate account after adding trade:",
        recalcError,
      );
    }

    try {
      const { reevaluateAffectedDay } = require("../services/compliance-service");
      await reevaluateAffectedDay({
        userId,
        accountId: new mongoose.Types.ObjectId(accountId),
        date: tradeToSave.dateTime,
      });
    } catch (complianceError) {
      console.error("Failed to recalculate daily trade compliance after create:", complianceError);
    }

    return res.status(201).json({
      success: true,
      trade: normalizeTradeResponse(
        savedTrade.toObject ? savedTrade.toObject() : savedTrade,
      ),
    });
  } catch (error) {
    console.error("AddTrade error:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

const getAllTrades = async (req, res) => {
  try {
    const userId = req.userID || req.user?._id;
    if (!userId) return res.status(401).json({ message: "Unauthorized" });

    const {
      page = 1,
      limit = 8,

      symbol,
      marketType,
      status,
      result,
      direction,

      pnlOperator,
      pnlValue,

      rrOperator,
      rrValue,

      startDate,
      endDate,

      startTradeNumber,
      endTradeNumber,
      accountId,
      strategy,
      tag,
      sortBy = "date",
      includeImported,
    } = req.query;

    const skip = (Number(page) - 1) * Number(limit);

    /** ---------------- BUILD QUERY ---------------- */
    const query = { userId };
    // By default exclude soft-deleted records; allow override with includeDeleted=true
    if (!req.query.includeDeleted || req.query.includeDeleted === "false") {
      query.deleted = { $ne: true };
    }

    if (symbol) {
      const escapedSymbol = String(symbol).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { symbol: { $regex: escapedSymbol, $options: "i" } },
        { canonicalSymbol: { $regex: escapedSymbol, $options: "i" } },
        { providerSymbol: { $regex: escapedSymbol, $options: "i" } },
      ];
    }

    if (marketType) query.marketType = marketType;
    if (status) query.tradeStatus = status;
    if (result) query.tradeResult = result;
    if (direction) query.tradeDirection = direction;

    if (accountId) {
      if (!mongoose.Types.ObjectId.isValid(accountId)) {
        return res.status(400).json({ message: "Invalid accountId" });
      }
      query.accountId = accountId;
    }

    if (strategy) {
      if (!mongoose.Types.ObjectId.isValid(strategy)) {
        return res.status(400).json({ message: "Invalid strategy" });
      }
      query.strategy = strategy;
    }

    if (tag) {
      if (!mongoose.Types.ObjectId.isValid(tag)) {
        return res.status(400).json({ message: "Invalid tag" });
      }
      query.tags = tag;
    }

    const isPro = await getEffectiveProAccess(userId);
    if ((pnlValue || rrValue) && !isPro) {
      return res.status(403).json({
        message: "P&L and risk-to-reward filters are available on the Pro plan. Upgrade to Pro.",
        code: "PRO_FILTER_REQUIRED",
      });
    }

    if (pnlValue) {
      query.pnl = {
        [pnlOperator === ">" ? "$gt" : pnlOperator === "<" ? "$lt" : "$eq"]:
          Number(pnlValue),
      };
    }

    if (rrValue) {
      query.rr = {
        [rrOperator === ">" ? "$gt" : rrOperator === "<" ? "$lt" : "$eq"]:
          Number(rrValue),
      };
    }

    if (startDate || endDate) {
      query.dateTime = {};
      if (startDate) query.dateTime.$gte = new Date(startDate);
      if (endDate) query.dateTime.$lte = new Date(endDate);
    }

    if (startTradeNumber || endTradeNumber) {
      query.tradeNumber = {};
      if (startTradeNumber) query.tradeNumber.$gte = Number(startTradeNumber);
      if (endTradeNumber) query.tradeNumber.$lte = Number(endTradeNumber);
    }

    const shouldIncludeImported = parseIncludeImported(includeImported, true);
    if (!shouldIncludeImported) {
      query.isImported = false;
    }

    const sortMap = {
      date: { dateTime: -1 },
      pnl: { pnl: -1, dateTime: -1 },
      rr: { rr: -1, dateTime: -1 },
    };
    const sortConfig = sortMap[sortBy] || sortMap.date;

    /** ---------------- QUERY DB ---------------- */
    // ✅ PERFORMANCE: Cap max limit to prevent huge payloads
    const maxLimit = Math.min(Number(limit), 50); // Max 50 trades per request

    const [trades, totalTrades] = await Promise.all([
      Trade.find(query)
        .sort(sortConfig)
        .skip(skip)
        .limit(maxLimit)
        .populate("tags", "name colour") // Only select needed fields
        .populate("strategy", "name description")
        .lean(), // ✅ Returns plain JS objects (faster, less memory)

      Trade.countDocuments(query),
    ]);

    res.status(200).json({
      trades: trades.map(normalizeTradeResponse),
      stats: { filteredTrades: totalTrades, totalTrades },
      pagination: {
        page: Number(page),
        limit: maxLimit,
        totalPages: Math.ceil(totalTrades / maxLimit),
      },
    });
  } catch (err) {
    console.error("getAllTrades error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

const getTradeByID = async (req, res) => {
  try {
    const userId = req.userID || req.user?._id;
    if (!userId) return res.status(401).json({ message: "Unauthorized" });

    const trade = await Trade.findOne({
      _id: req.params.id,
      userId,
      deleted: { $ne: true },
    })
      .populate("tags", "name colour")
      .populate("strategy", "name description")
      .lean();

    if (!trade) return res.status(404).json({ message: "Trade not found" });
    res.status(200).json(normalizeTradeResponse(trade));
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

const closeTradeByID = async (req, res, next) => {
  try {
    const userId = req.user && (req.user.id || req.user._id);
    if (!userId) return res.status(401).json({ message: "Unauthorized" });

    const tradeId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(tradeId)) {
      return res.status(400).json({ message: "Invalid trade id" });
    }

    const {
      exitedPrice,
      pnl,
      rr,
      tradeResult,
      balanceAfterTrade,
      exitTimestamps,
      exitTime,
      session,
      tradeGrade,
      tradeConfidence,
      confidence,
      strategy,
      tradeStatus: requestedTradeStatus,
    } = req.body;

    const trade = await Trade.findById(tradeId).lean();
    if (!trade) return res.status(404).json({ message: "Trade not found" });

    if (String(trade.userId) !== String(userId)) {
      return res
        .status(403)
        .json({ message: "Not allowed to close this trade" });
    }

    const hasExitLevels = Array.isArray(exitedPrice) && exitedPrice.length > 0;

    if (!hasExitLevels) {
      const update = {};

      const requestedStatus =
        (requestedTradeStatus || "").toString().trim().toLowerCase();
      if (requestedStatus === "missed") {
        update.tradeStatus = "missed";
        update.pnl = 0;
        update.slippage = 0;
        update.commission = 0;
        update.riskAmount = 0;
        update.riskPercent = 0;
        update.rr = 0;
        update.tradeResult = "missed";
        update.hypotheticalPnl = trade.hypotheticalPnl ?? null;
        update.hypotheticalResult = trade.hypotheticalResult || "pending";
        update.realizedPnlBeforeMissed =
          trade.realizedPnlBeforeMissed ??
          (trade.pnl != null ? trade.pnl : null);
      } else if (requestedStatus === "exited") {
        update.tradeStatus = "exited";
      }

      if (session !== undefined) {
        update.session = (session || "").toString().trim().toLowerCase();
      }
      if (tradeGrade !== undefined) {
        update.tradeGrade = normalizeTradeGrade(tradeGrade);
      }

      const incomingConfidence = normalizeTradeConfidence(
        tradeConfidence ?? confidence,
      );
      const existingConfidence = normalizeTradeConfidence(
        trade.tradeConfidence ?? trade.confidence,
      );

      if (incomingConfidence !== null) {
        if (
          existingConfidence !== null &&
          Number(existingConfidence) !== Number(incomingConfidence)
        ) {
          return res.status(409).json({
            message: "Trade confidence can only be set once.",
          });
        }

        if (existingConfidence === null) {
          update.tradeConfidence = incomingConfidence;
          update.confidence = incomingConfidence;
        }
      }

      if (strategy !== undefined) {
        const normalizedStrategy = (strategy || "").toString().trim();
        if (!normalizedStrategy) {
          update.strategy = null;
        } else if (mongoose.Types.ObjectId.isValid(normalizedStrategy)) {
          update.strategy = new mongoose.Types.ObjectId(normalizedStrategy);
        } else {
          return res.status(400).json({ message: "Invalid strategy" });
        }
      }

      if (Object.keys(update).length === 0) {
        return res.status(400).json({
          message: "No updatable trade fields were provided.",
        });
      }

      const updated = await Trade.findOneAndUpdate(
        { _id: tradeId, userId },
        { $set: update },
        { new: true },
      )
        .populate("tags", "name colour")
        .populate("strategy", "name description")
        .lean();

      if (!updated) {
        return res.status(404).json({ message: "Trade not found" });
      }

      try {
        await auditService.log({
          action: "update",
          collection: "trades",
          documentId: updated._id,
          userId,
          before: trade,
          after: updated,
          metadata: { source: req.ip },
        });
      } catch (e) {
        console.error("Failed to write audit log for trade metadata update", e);
      }

      try {
        const { evaluateTradeRules } = require("../services/compliance-service");
        await evaluateTradeRules(updated, userId, updated.accountId);
      } catch (complianceError) {
        console.error("Failed to evaluate trade compliance after update:", complianceError        );
      }

      try {
        const { reevaluateAffectedDay } = require("../services/compliance-service");
        await reevaluateAffectedDay({
          userId,
          accountId: trade.accountId,
          date: trade.dateTime,
        });
      } catch (complianceError) {
        console.error("Failed to recalculate daily trade compliance after update:", complianceError);
      }

      return res.status(200).json({
        success: true,
        trade: normalizeTradeResponse(updated),
      });
    }

    for (const lvl of exitedPrice) {
      if (typeof lvl !== "object") {
        return res.status(400).json({
          message: "Each exit level must be an object with price and volume",
        });
      }
      const p = Number(lvl.price);
      const v = Number(lvl.volume);
      if (!isFinite(p) || p <= 0 || !isFinite(v) || v < 0) {
        return res.status(400).json({
          message: "Exit levels must have valid numeric price and volume",
        });
      }
    }

    const totalVolume = exitedPrice.reduce(
      (s, l) => s + Number(l.volume || 0),
      0,
    );
    if (Math.abs(totalVolume - 100) > 0.01 && totalVolume !== 0) {
      return res.status(400).json({
        message:
          "Sum of exit volumes should equal 100 if volumes are percentages.",
      });
    }

    if (pnl !== undefined && !isFinite(Number(pnl))) {
      return res.status(400).json({ message: "pnl must be a valid number" });
    }
    if (rr !== undefined && !isFinite(Number(rr))) {
      return res.status(400).json({ message: "rr must be a valid number" });
    }
    if (
      balanceAfterTrade !== undefined &&
      !isFinite(Number(balanceAfterTrade))
    ) {
      return res
        .status(400)
        .json({ message: "balanceAfterTrade must be a valid number" });
    }

    const normalizedPnl = Number(pnl);
    const safePnl = Number.isFinite(normalizedPnl) ? normalizedPnl : 0;
    const safeTradeResult = tradeResult || getTradeResultFromPnl(safePnl);

    const rawStatus = (trade.tradeStatus || trade.status || "")
      .toString()
      .toLowerCase()
      .trim();
    if (!["live", "exited", "closed", "missed"].includes(rawStatus)) {
      return res.status(409).json({
        message: `Trade is not live (current status: ${trade.tradeStatus})`,
      });
    }
    const targetStatus =
      (requestedTradeStatus || "").toString().trim().toLowerCase() ||
      (rawStatus === "missed" ? "missed" : "exited");

    if (!["live", "exited", "missed"].includes(targetStatus)) {
      return res.status(400).json({ message: "Invalid trade status" });
    }

    const normalizedExitedPrice = exitedPrice.map((lvl) => ({
      price: Number(lvl.price),
      volume: Number(lvl.volume),
    }));
    let update;

    if (targetStatus === "missed") {
      const candidate = {
        ...trade,
        exitedPrice: normalizedExitedPrice,
      };
      const calculatedHypotheticalPnl =
        calculateHypotheticalPnl(candidate);
      const hasIncomingPnl = Number.isFinite(Number(pnl));
      const hypotheticalPnl = hasIncomingPnl
        ? roundCurrency(Number(pnl))
        : calculatedHypotheticalPnl;
      const hypotheticalResult =
        hypotheticalPnl == null
          ? "pending"
          : hypotheticalPnl > 0
            ? "win"
            : hypotheticalPnl < 0
              ? "loss"
              : "breakeven";

      update = {
        exitedPrice: normalizedExitedPrice,
        pnl: 0,
        rr: 0,
        slippage: 0,
        commission: 0,
        riskAmount: 0,
        riskPercent: 0,
        tradeResult: "missed",
        hypotheticalPnl,
        hypotheticalResult,
        pnlReviewRequired:
          hypotheticalPnl == null && !hasIncomingPnl,
        balanceAfterTrade: trade.balanceAfterTrade ?? null,
        tradeStatus: "missed",
        realizedPnlBeforeMissed:
          rawStatus === "exited" || rawStatus === "closed"
            ? (trade.pnl ?? trade.realizedPnlBeforeMissed ?? null)
            : (trade.realizedPnlBeforeMissed ?? null),
      };
    } else {
      update = {
        exitedPrice: normalizedExitedPrice,
        pnl: pnl !== undefined ? safePnl : (trade.pnl ?? 0),
        rr: rr !== undefined ? Number(rr) : (trade.rr ?? 0),
        tradeResult: safeTradeResult || trade.tradeResult || "breakeven",
        balanceAfterTrade:
          balanceAfterTrade !== undefined
            ? Number(balanceAfterTrade)
            : (trade.balanceAfterTrade ?? null),
        tradeStatus: "exited",
      };
      if (rawStatus === "missed") {
        update.hypotheticalPnl = trade.hypotheticalPnl ?? null;
        update.hypotheticalResult = trade.hypotheticalResult || "pending";
      }

    }

    let parsedExitTimestamps = exitTimestamps;
    if (typeof parsedExitTimestamps === "string") {
      try {
        parsedExitTimestamps = JSON.parse(parsedExitTimestamps);
      } catch {
        parsedExitTimestamps = [];
      }
    }

    const normalizedExitTimestamps = Array.isArray(parsedExitTimestamps)
      ? parsedExitTimestamps.map((e, index) => ({
          price: Number(e.price ?? exitedPrice[index]?.price ?? 0),
          volume: Number(e.volume ?? exitedPrice[index]?.volume ?? 0),
          timestamp: toDate(e.timestamp),
        }))
      : [];

    const closeTimestamp =
      toDate(exitTime) ||
      getLatestDate(normalizedExitTimestamps.map((e) => e.timestamp)) ||
      new Date();

    const tradeEntryTimestamp =
      toDate(trade.entryTime || trade.dateTime) || closeTimestamp;
    const invalidExitTime = normalizedExitTimestamps.some(
      (exit) =>
        exit.timestamp &&
        exit.timestamp.getTime() < tradeEntryTimestamp.getTime(),
    );
    if (invalidExitTime) {
      return res.status(400).json({
        message: "Exit time cannot be earlier than entry time.",
      });
    }

    update.exitTime = closeTimestamp;
    update.exitTimestamps =
      normalizedExitTimestamps.length > 0
        ? normalizedExitTimestamps.map((lvl) => ({
            ...lvl,
            timestamp: lvl.timestamp || closeTimestamp,
          }))
        : exitedPrice.map((lvl) => ({
            price: Number(lvl.price),
            volume: Number(lvl.volume),
            timestamp: closeTimestamp,
          }));

    const durationFields = getDurationFields(
      trade.entryTime || trade.dateTime,
      closeTimestamp,
    );
    update.durationMinutes = durationFields.durationMinutes;
    update.durationHours = durationFields.durationHours;
    update.durationText = durationFields.durationText;

    const filter = { _id: tradeId, userId: userId };
    const opts = { new: true, returnDocument: "after" };
    const updated = await Trade.findOneAndUpdate(filter, update, opts)
      .populate("tags", "name colour")
      .populate("strategy", "name description")
      .lean();

    if (!updated) {
      return res.status(409).json({
        message: "Trade was already closed or modified by another action",
      });
    }

    // Audit log for close/update
    try {
      await auditService.log({
        action: "update",
        collection: "trades",
        documentId: updated._id,
        userId,
        before: trade,
        after: updated,
        metadata: { source: req.ip },
      });
    } catch (e) {
      console.error("Failed to write audit log for trade close/update", e);
    }

    // ✅ CRITICAL FIX: Recalculate account balance after closing trade
    try {
      const {
        recalculateAccountTrades,
      } = require("../services/account-recalculation-service");
      await recalculateAccountTrades({
        userId,
        accountId: trade.accountId,
      });
    } catch (recalcError) {
      console.error(
        "Failed to recalculate account after closing trade:",
        recalcError,
      );
    }

    try {
      const { reevaluateAffectedDay } = require("../services/compliance-service");
      await reevaluateAffectedDay({
        userId,
        accountId: trade.accountId,
        date: trade.dateTime,
      });
    } catch (complianceError) {
      console.error("Failed to recalculate daily trade compliance after close:", complianceError);
    }

    try {
      const { evaluateTradeRules } = require("../services/compliance-service");
      await evaluateTradeRules(updated, userId, updated.accountId);
    } catch (complianceError) {
      console.error("Failed to evaluate trade compliance after close:", complianceError);
    }

    return res.status(200).json({
      success: true,
      trade: normalizeTradeResponse(updated),
    });
  } catch (err) {
    console.error("closeTrade error:", err);
    return res.status(500).json({
      message:
        err?.message || String(err) || "Server error while closing trade",
    });
  }
};

const deleteTradeById = async (req, res, next) => {
  try {
    const id = req.params.id;
    const userId = req.userID || req.user?._id;
    const trade = await Trade.findOne({ _id: id, userId }).lean();
    if (!trade) return res.status(404).json({ message: "Trade not found" });

    // Soft-delete: set flags
    const updated = await Trade.findOneAndUpdate(
      { _id: id },
      { deleted: true, deletedAt: new Date(), deletedBy: userId },
      { new: true },
    ).lean();
    await clearTradeEvaluations(trade, userId);

    // Audit log
    try {
      await auditService.log({
        action: "delete",
        collection: "trades",
        documentId: id,
        userId,
        before: trade,
        after: updated,
        metadata: { source: req.ip },
      });
    } catch (e) {
      console.error("Failed to write audit log for trade delete", e);
    }

    // ✅ CRITICAL FIX: Recalculate account balance after deletion
    try {
      const {
        recalculateAccountTrades,
      } = require("../services/account-recalculation-service");
      await recalculateAccountTrades({
        userId,
        accountId: trade.accountId,
      });
    } catch (recalcError) {
      console.error(
        "Failed to recalculate account after trade delete:",
        recalcError,
      );
    }

    try {
      const { reevaluateAffectedDay } = require("../services/compliance-service");
      await reevaluateAffectedDay({
        userId,
        accountId: trade.accountId,
        date: trade.dateTime,
      });
    } catch (complianceError) {
      console.error("Failed to recalculate daily trade compliance after deletion:", complianceError);
    }

    res.status(200).json({ message: "trade soft-deleted", recalculated: true });
  } catch (error) {
    return res.status(400).json({ message: error });
  }
};

const updateTradeNotesById = async (req, res) => {
  try {
    const id = req.params.id;
    const tardeNotes = req.body;
    const response = await Trade.updateOne({ _id: id }, { $set: tardeNotes });
    res.status(200).json({ message: "update success" });
  } catch (error) {
    res.status(400).json({ message: "failed to update notes" });
  }
};

const updateTradeTagsById = async (req, res) => {
  try {
    const { id } = req.params;
    const { tags } = req.body;
    const userId = req.userID || req.user?._id;

    // Validate tags is an array
    if (!Array.isArray(tags)) {
      return res.status(400).json({ message: "Tags must be an array" });
    }

    // Find and update the trade
    const updatedTrade = await Trade.findOneAndUpdate(
      { _id: id, userId },
      { tags },
      { new: true },
    )
      .populate("tags")
      .populate("strategy", "name description");

    if (!updatedTrade) {
      return res.status(404).json({ message: "Trade not found" });
    }

    res.status(200).json(updatedTrade);
  } catch (error) {
    console.error("Error updating tags:", error);
    res.status(500).json({ message: "Failed to update tags" });
  }
};

const updateTradeScreenshots = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.userID || req.user?._id;

    const files = Array.isArray(req.files) ? req.files : [];

    if (files.length === 0) {
      return res.status(400).json({ message: "No files uploaded" });
    }

    const isPro = await getEffectiveProAccess(req.userID || req.user?._id);

    const uploadLimit = getMaxScreenshots(isPro);

    // ✅ Check existing screenshots on the trade
    const existingTrade = await Trade.findOne({ _id: id, userId });
    if (!existingTrade) {
      return res.status(404).json({ message: "Trade not found" });
    }

    const currentScreenshotCount = existingTrade.screenshots?.length || 0;
    const totalAfterUpload = currentScreenshotCount + files.length;

    if (totalAfterUpload > uploadLimit) {
      return res.status(400).json({
        message: `Total screenshots cannot exceed ${uploadLimit}. You currently have ${currentScreenshotCount} screenshot(s).`,
      });
    }

    const screenshotUrls = [];
    for (const file of files) {
      try {
        const result = await new Promise((resolve, reject) => {
          const uploadStream = cloudinary.uploader.upload_stream(
            { folder: "trading-journal/trades" },
            (error, uploadResult) => {
              if (error) return reject(error);
              resolve(uploadResult);
            },
          );
          uploadStream.end(file.buffer);
        });

        if (result?.secure_url) {
          screenshotUrls.push(result.secure_url);
        }
      } catch (err) {
        console.error("Cloudinary upload error:", err);
      }
    }

    const updatedTrade = await Trade.findOneAndUpdate(
      { _id: id, userId },
      { $push: { screenshots: { $each: screenshotUrls } } },
      { new: true },
    )
      .populate("tags")
      .populate("strategy", "name description");

    if (!updatedTrade) {
      return res.status(404).json({ message: "Trade not found" });
    }

    res.status(200).json(updatedTrade);
  } catch (error) {
    console.error("Error updating screenshots:", error);
    res.status(500).json({ message: "Failed to update screenshots" });
  }
};

const deleteTradeScreenshot = async (req, res) => {
  try {
    const { id } = req.params;
    const { screenshotUrl } = req.body;
    const userId = req.userID || req.user?._id;

    if (!screenshotUrl) {
      return res.status(400).json({ message: "Screenshot URL required" });
    }

    const updatedTrade = await Trade.findOneAndUpdate(
      { _id: id, userId },
      { $pull: { screenshots: screenshotUrl } },
      { new: true },
    )
      .populate("tags")
      .populate("strategy", "name description");

    if (!updatedTrade) {
      return res.status(404).json({ message: "Trade not found" });
    }

    // Optional: Delete from Cloudinary
    try {
      const urlParts = screenshotUrl.split("/");
      const filename = urlParts[urlParts.length - 1];
      const publicId = `trading-journal/trades/${filename.split(".")[0]}`;
      await cloudinary.uploader.destroy(publicId);
    } catch (err) {
      console.error("Cloudinary delete error:", err);
    }

    res.status(200).json(updatedTrade);
  } catch (error) {
    console.error("Error deleting screenshot:", error);
    res.status(500).json({ message: "Failed to delete screenshot" });
  }
};

const restoreTradeById = async (req, res) => {
  try {
    const id = req.params.id;
    const userId = req.userID || req.user?._id;
    const trade = await Trade.findOne({ _id: id, userId }).lean();
    if (!trade) return res.status(404).json({ message: "Trade not found" });

    const isPro = await getEffectiveProAccess(userId);
    const maxTrades = getMaxTrades(isPro);
    const savedTradeCount = await Trade.countDocuments({
      userId,
      deleted: { $ne: true },
    });
    if (trade.deleted && savedTradeCount >= maxTrades) {
      return res.status(403).json({
        message: `Free plan trade limit (${maxTrades}) reached. Upgrade to Pro to restore this trade.`,
        code: "TRADE_LIMIT_REACHED",
      });
    }

    const updated = await Trade.findOneAndUpdate(
      { _id: id, userId },
      { deleted: false, deletedAt: null, deletedBy: null },
      { new: true },
    ).lean();
    await syncTradeEvaluations(updated, userId);

    try {
      await auditService.log({
        action: "restore",
        collection: "trades",
        documentId: id,
        userId,
        before: trade,
        after: updated,
        metadata: { source: req.ip },
      });
    } catch (e) {
      console.error("Failed to write audit log for trade restore", e);
    }

    res.status(200).json({ message: "trade restored", trade: updated });
  } catch (err) {
    console.error("restoreTrade error:", err);
    res.status(500).json({ message: "Failed to restore trade" });
  }
};

const undoTradeById = async (req, res) => {
  try {
    const id = req.params.id;
    const userId = req.userID || req.user?._id;
    const recent = await auditService.getRecentForDocument("trades", id, 5);
    if (!recent || recent.length === 0) {
      return res.status(404).json({ message: "No audit history to undo" });
    }

    const last = recent[0];
    if (last.action === "create") {
      // Undo create = soft-delete
      const deleted = await Trade.findOneAndUpdate(
        { _id: id },
        { deleted: true, deletedAt: new Date(), deletedBy: userId },
        { new: true },
      ).lean();
      await clearTradeEvaluations(deleted, userId);
      await auditService.log({
        action: "undo",
        collection: "trades",
        documentId: id,
        userId,
        before: last.after,
        after: deleted,
      });
      return res
        .status(200)
        .json({ message: "create undone (soft-deleted)", trade: deleted });
    }

    if (last.action === "update" || last.action === "undo") {
      const before = last.before || {};
      const current = await Trade.findById(id).lean();
      if (!current) return res.status(404).json({ message: "Trade not found" });
      // apply before snapshot
      const applied = await Trade.findOneAndUpdate({ _id: id }, before, {
        new: true,
      }).lean();
      await syncTradeEvaluations(applied, userId);
      await auditService.log({
        action: "undo",
        collection: "trades",
        documentId: id,
        userId,
        before: current,
        after: applied,
      });
      return res
        .status(200)
        .json({ message: "undo successful", trade: applied });
    }

    if (last.action === "delete") {
      // restore
      const restored = await Trade.findOneAndUpdate(
        { _id: id },
        { deleted: false, deletedAt: null, deletedBy: null },
        { new: true },
      ).lean();
      await syncTradeEvaluations(restored, userId);
      await auditService.log({
        action: "undo",
        collection: "trades",
        documentId: id,
        userId,
        before: last.before,
        after: restored,
      });
      return res
        .status(200)
        .json({ message: "undo delete (restored)", trade: restored });
    }

    return res.status(400).json({ message: "Unsupported undo action" });
  } catch (err) {
    console.error("undoTrade error:", err);
    res.status(500).json({ message: "Failed to undo trade" });
  }
};

// Update exports
module.exports = {
  AddTrade,
  getAllTrades,
  getTradeByID,
  closeTradeByID,
  deleteTradeById,
  updateTradeNotesById,
  updateTradeTagsById,
  updateTradeScreenshots,
  deleteTradeScreenshot,
  restoreTradeById,
  undoTradeById,
};
