const mongoose = require("mongoose");
const User = require("../models/user-model");
const Account = require("../models/account-model");
const Strategy = require("../models/strategy-model");
const Trade = require("../models/trade-model");
const TradingRule = require("../models/trading-rule-model");
const { getMaxActiveRules } = require("../config/planLimits");
const { hasEffectiveProAccess } = require("../services/pro-access-service");
const RuleEvaluation = require("../models/rule-evaluation-model");
const {
  RULE_TYPES,
  evaluateTradeCompliance,
  evaluateAccountCompliance,
  ruleAppliesToTrade,
  ruleHasStrategyScope,
  getExistingRules,
} = require("../services/compliance-service");

const getUserId = (req) => req.userID || req.user?._id;
const validId = (value) => mongoose.Types.ObjectId.isValid(value);
const activeRuleLocks = new Map();
const allowedTradeScopes = new Set(["live", "backtested", "closed", "open", "missed"]);
const allTradeScopes = ["live", "backtested", "closed", "open", "missed"];

const withActiveRuleLock = async (userId, callback) => {
  const previous = activeRuleLocks.get(String(userId)) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => current);
  activeRuleLocks.set(String(userId), queued);
  await previous;
  try {
    return await callback();
  } finally {
    release();
    if (activeRuleLocks.get(String(userId)) === queued) {
      activeRuleLocks.delete(String(userId));
    }
  }
};

const normalizeTradeScopes = (body, existing) => {
  let scopes = body.tradeScopes ?? existing?.tradeScopes;
  if (scopes == null || (Array.isArray(scopes) && scopes.length === 0)) {
    const legacyScope = body.tradeTypeScope ?? existing?.tradeTypeScope ?? "live";
    scopes = legacyScope === "all" ? ["live", "backtested"] : [legacyScope];
  } else if (!Array.isArray(scopes)) {
    scopes = [scopes];
  }
  if (scopes.includes("all")) scopes = allTradeScopes;
  if (!scopes.length || scopes.some((scope) => !allowedTradeScopes.has(scope))) {
    throw new Error("tradeScopes must contain supported trade scopes.");
  }
  scopes = [...new Set(scopes)];
  const tradeTypeScope = scopes.includes("live") && scopes.includes("backtested")
    ? "all"
    : scopes.includes("backtested") ? "backtested" : "live";
  return { tradeScopes: scopes, tradeTypeScope };
};

const normalizeStrategyIds = (body, existing) => {
  let strategyIds;
  if (body.strategyIds !== undefined) {
    strategyIds = body.strategyIds;
  } else if (body.strategyId !== undefined) {
    strategyIds = body.strategyId ? [body.strategyId] : [];
  } else {
    const currentIds = Array.isArray(existing?.strategyIds) ? existing.strategyIds.filter(Boolean) : [];
    strategyIds = currentIds.length ? currentIds : existing?.strategyId ? [existing.strategyId] : [];
  }
  if (typeof strategyIds === "string") strategyIds = [strategyIds];
  if (!Array.isArray(strategyIds)) throw new Error("strategyIds must be an array.");
  if (strategyIds.some((strategyId) => String(strategyId).toLowerCase() === "all")) {
    strategyIds = [];
  }
  strategyIds = [...new Set(strategyIds.filter(Boolean).map(String))];
  if (strategyIds.some((strategyId) => !validId(strategyId))) {
    throw new Error("Every strategyId must be valid.");
  }
  return {
    strategyIds,
    strategyId: strategyIds.length === 1 ? strategyIds[0] : null,
  };
};

const validateRuleInput = async (body, userId, existing = null) => {
  const accountId = body.accountId || existing?.accountId;
  const { strategyId, strategyIds } = normalizeStrategyIds(body, existing);
  const category = body.category || existing?.category;
  const ruleType = body.ruleType || existing?.ruleType;
  const config = body.config ?? existing?.config;
  const { tradeScopes, tradeTypeScope } = normalizeTradeScopes(body, existing);
  const normalizedConfig = ruleType === "allowed_time_window"
    ? TradingRule.normalizeTimeWindowConfig(config)
    : config;
  if (!validId(accountId)) throw new Error("Valid accountId is required");
  const account = await Account.findOne({ _id: accountId, userId, deleted: { $ne: true } })
    .select("timezone timeZone").lean();
  if (!account) throw new Error("Account not found");
  if (!RULE_TYPES.has(ruleType) || TradingRule.validateCategory(category, ruleType)) throw new Error("Unsupported rule type for category");
  const configError = TradingRule.validateConfig(ruleType, normalizedConfig);
  if (configError) throw new Error(configError);
  if (strategyIds.length && await Strategy.countDocuments({
    _id: { $in: strategyIds },
    accountId,
    userId,
    deleted: { $ne: true },
  }) !== strategyIds.length) {
    throw new Error("Strategy does not belong to this account");
  }
  if (!body.name && !existing?.name) throw new Error("Rule name is required");
  if (ruleType === "allowed_time_window" && !Array.isArray(normalizedConfig.windows)) {
    throw new Error("windows must contain valid 24-hour startTime and endTime values.");
  }
  if (ruleType === "allowed_time_window" && !normalizedConfig.timezone) {
    const user = await User.findById(userId).select("timezone timeZone").lean();
    normalizedConfig.timezone = account.timezone || account.timeZone || user?.timezone || user?.timeZone || "UTC";
  }
  return {
    accountId,
    strategyId,
    strategyIds,
    category,
    ruleType,
    config: normalizedConfig,
    evaluationMode: "auto",
    tradeScopes,
    tradeTypeScope,
  };
};

const listRules = async (req, res) => {
  try {
    const userId = getUserId(req);
    const { accountId, category, strategyId, enabled, severity, search } = req.query;
    if (!validId(accountId)) return res.status(400).json({ message: "Valid accountId is required" });
    const query = { userId, accountId };
    if (category) query.category = category;
    if (strategyId) query.strategyId = strategyId === "global" ? null : strategyId;
    if (enabled !== undefined) query.enabled = enabled === "true";
    if (severity) query.severity = severity;
    if (search?.trim()) query.name = { $regex: search.trim(), $options: "i" };
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
    const [rules, total] = await Promise.all([
      TradingRule.find(query)
        .populate("strategyId", "name")
        .populate("strategyIds", "name")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      TradingRule.countDocuments(query),
    ]);
    return res.json({ rules, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch trading rules" });
  }
};

const createRule = async (req, res) => {
  try {
    const userId = getUserId(req);
    const scope = await validateRuleInput(req.body, userId);
    const rule = await withActiveRuleLock(userId, async () => {
      const user = await User.findById(userId).select("plan planExpiresAt");
      const isPro = await hasEffectiveProAccess(user);
      const maxActiveRules = getMaxActiveRules(isPro);
      const activeRuleCount = await TradingRule.countDocuments({
        userId,
        enabled: true,
      });
      if (activeRuleCount >= maxActiveRules && req.body.enabled !== false) {
        const error = new Error(
          `Free plan active trading rule limit (${maxActiveRules}) reached. Upgrade to Pro.`,
        );
        error.code = "ACTIVE_RULE_LIMIT_REACHED";
        throw error;
      }
      return TradingRule.create({ ...req.body, ...scope, userId });
    });
    await evaluateAccountCompliance({ userId, accountId: rule.accountId });
    return res.status(201).json(rule);
  } catch (error) {
    return res.status(error.code === "ACTIVE_RULE_LIMIT_REACHED" ? 403 : 400).json({
      message: error.message,
      ...(error.code ? { code: error.code } : {}),
    });
  }
};

const updateRule = async (req, res) => {
  try {
    const userId = getUserId(req);
    const rule = await TradingRule.findOne({ _id: req.params.id, userId });
    if (!rule) return res.status(404).json({ message: "Rule not found" });
    const scope = await validateRuleInput(req.body, userId, rule);
    await withActiveRuleLock(userId, async () => {
      if (req.body.enabled === true && rule.enabled !== true) {
        const user = await User.findById(userId).select("plan planExpiresAt");
        const isPro = await hasEffectiveProAccess(user);
        const maxActiveRules = getMaxActiveRules(isPro);
        const activeRuleCount = await TradingRule.countDocuments({
          userId,
          enabled: true,
          _id: { $ne: rule._id },
        });
        if (activeRuleCount >= maxActiveRules) {
          const error = new Error(
            `Free plan active trading rule limit (${maxActiveRules}) reached. Upgrade to Pro.`,
          );
          error.code = "ACTIVE_RULE_LIMIT_REACHED";
          throw error;
        }
      }
      Object.assign(rule, req.body, scope);
      await rule.save();
    });
    await evaluateAccountCompliance({ userId, accountId: rule.accountId });
    return res.json(rule);
  } catch (error) {
    return res.status(error.code === "ACTIVE_RULE_LIMIT_REACHED" ? 403 : 400).json({
      message: error.message,
      ...(error.code ? { code: error.code } : {}),
    });
  }
};

const deleteRule = async (req, res) => {
  try {
    const userId = getUserId(req);
    const rule = await TradingRule.findOneAndDelete({ _id: req.params.id, userId });
    if (!rule) return res.status(404).json({ message: "Rule not found" });
    await RuleEvaluation.deleteMany({ ruleId: rule._id });
    const existingRuleIds = await TradingRule.distinct("_id", { deleted: { $ne: true } });
    await RuleEvaluation.deleteMany({ ruleId: { $nin: existingRuleIds } });
    await evaluateAccountCompliance({ userId, accountId: rule.accountId });
    return res.json({ message: "Rule deleted", rule });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to delete trading rule" });
  }
};

const summaryRuleScopeMatch = {
  $expr: {
    $let: {
      vars: {
        configuredScopes: { $ifNull: ["$rule.tradeScopes", []] },
        legacyScope: { $ifNull: ["$rule.tradeTypeScope", "live"] },
        tradeMode: { $toLower: { $ifNull: ["$trade.tradeMode", "live"] } },
        tradeStatus: {
          $cond: [
            { $eq: [{ $toLower: { $ifNull: ["$trade.execution", ""] } }, "missed"] },
            "missed",
            { $toLower: { $ifNull: ["$trade.tradeStatus", ""] } },
          ],
        },
        configuredStrategyIds: { $ifNull: ["$rule.strategyIds", []] },
        legacyStrategyId: { $ifNull: ["$rule.strategyId", null] },
      },
      in: {
        $let: {
          vars: {
            scopes: {
              $cond: [
                { $gt: [{ $size: "$$configuredScopes" }, 0] },
                "$$configuredScopes",
                {
                  $switch: {
                    branches: [
                      { case: { $eq: ["$$legacyScope", "all"] }, then: ["live", "backtested"] },
                      { case: { $eq: ["$$legacyScope", "backtested"] }, then: ["backtested"] },
                    ],
                    default: ["live"],
                  },
                },
              ],
            },
            strategyIds: {
              $cond: [
                { $gt: [{ $size: "$$configuredStrategyIds" }, 0] },
                "$$configuredStrategyIds",
                { $cond: [{ $eq: ["$$legacyStrategyId", null] }, [], ["$$legacyStrategyId"]] },
              ],
            },
          },
          in: {
            $and: [
              {
                $or: [
                  { $eq: [{ $size: "$$strategyIds" }, 0] },
                  { $in: ["$trade.strategy", "$$strategyIds"] },
                ],
              },
              {
                $or: [
                  {
                    $and: [
                      { $eq: ["$$tradeStatus", "missed"] },
                      { $in: ["missed", "$$scopes"] },
                    ],
                  },
                  {
                    $and: [
                      { $ne: ["$$tradeStatus", "missed"] },
                      {
                        $or: [
                          { $and: [{ $eq: ["$$tradeMode", "backtest"] }, { $in: ["backtested", "$$scopes"] }] },
                          { $and: [{ $ne: ["$$tradeMode", "backtest"] }, { $in: ["live", "$$scopes"] }] },
                          { $and: [{ $in: ["$$tradeStatus", ["exited", "closed"]] }, { $in: ["closed", "$$scopes"] }] },
                          { $and: [{ $eq: ["$$tradeStatus", "live"] }, { $in: ["open", "$$scopes"] }] },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
    },
  },
};

const getTradeCompliance = async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!validId(req.params.tradeId)) return res.status(400).json({ message: "Invalid trade id" });
    const trade = await Trade.findOne({
      _id: req.params.tradeId,
      userId,
      deleted: { $ne: true },
    }).select("_id accountId").lean();
    if (!trade) return res.status(404).json({ message: "Trade not found" });
    const activeRules = await TradingRule.find({
      userId,
      accountId: trade.accountId,
      enabled: true,
      deleted: { $ne: true },
    }).select("_id").lean();
    return res.json(await RuleEvaluation.find({
      userId,
      accountId: trade.accountId,
      tradeId: trade._id,
      ruleId: { $in: activeRules.map((rule) => rule._id) },
    }).sort({ evaluatedAt: -1, createdAt: -1, _id: -1 }).lean());
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch compliance results" });
  }
};

const reevaluateTrade = async (req, res) => {
  try {
    return res.json({ evaluations: await evaluateTradeCompliance({ userId: getUserId(req), tradeId: req.params.tradeId }) });
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
};

const getSummary = async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!validId(userId)) return res.status(401).json({ message: "Unauthorized" });
    const query = { userId: new mongoose.Types.ObjectId(userId) };
    if (req.query.accountId) {
      if (!validId(req.query.accountId)) return res.status(400).json({ message: "Invalid accountId" });
      query.accountId = new mongoose.Types.ObjectId(req.query.accountId);
    }
    if (req.query.strategyId && !validId(req.query.strategyId)) {
      return res.status(400).json({ message: "Invalid strategyId" });
    }
    const startDate = req.query.startDate && new Date(req.query.startDate);
    const endDate = req.query.endDate && new Date(req.query.endDate);
    if ((startDate && Number.isNaN(startDate.getTime())) || (endDate && Number.isNaN(endDate.getTime()))) {
      return res.status(400).json({ message: "Invalid startDate or endDate" });
    }
    const existingRules = await getExistingRules({
      userId: query.userId,
      ...(query.accountId ? { accountId: query.accountId } : {}),
    });
    const validRuleIds = existingRules.map((rule) => rule._id);
    const activeRules = existingRules.filter((rule) => rule.enabled);
    const activeRuleIds = activeRules.map((rule) => rule._id);
    const page = Math.max(1, Number.parseInt(req.query.violationPage, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.violationLimit, 10) || 10));
    if (!validRuleIds.length || !activeRuleIds.length) {
      const emptyImpact = { count: 0, netPnl: 0, winRate: 0, expectancyR: 0, avgGiveback: 0 };
      return res.json({
        counts: { pass: 0, violation: 0, not_evaluable: 0 },
        passingChecks: 0,
        activeViolations: 0,
        notEvaluable: 0,
        complianceRate: null,
        violations: [],
        violationPagination: { total: 0, page, limit, totalPages: 1 },
        topRules: [],
        impactComparison: { cleanTrades: emptyImpact, violatedTrades: emptyImpact },
        byRule: [],
      });
    }
    const evaluationQuery = { ...query, ruleId: { $in: validRuleIds } };
    const latestEvaluations = [
      { $match: evaluationQuery },
      { $sort: { evaluatedAt: -1, createdAt: -1, _id: -1 } },
      { $group: { _id: { accountId: "$accountId", tradeId: "$tradeId", ruleId: "$ruleId" }, evaluation: { $first: "$$ROOT" } } },
      { $replaceRoot: { newRoot: "$evaluation" } },
      { $lookup: { from: "tradingrules", localField: "ruleId", foreignField: "_id", as: "rule" } },
      { $unwind: "$rule" },
      { $match: {
        "rule.enabled": true,
        $expr: { $and: [{ $eq: ["$rule.userId", "$userId"] }, { $eq: ["$rule.accountId", "$accountId"] }] },
      } },
      { $lookup: { from: "trades", localField: "tradeId", foreignField: "_id", as: "trade" } },
      { $unwind: "$trade" },
      { $match: {
        "trade.deleted": { $ne: true },
        $expr: { $and: [
          { $eq: ["$trade.userId", "$userId"] },
          { $eq: ["$trade.accountId", "$accountId"] },
          summaryRuleScopeMatch.$expr,
        ] },
      } },
    ];
    const violationMatch = { status: "violation" };
    if (req.query.ruleId && validId(req.query.ruleId)) {
      violationMatch.ruleId = new mongoose.Types.ObjectId(req.query.ruleId);
    }
    if (req.query.fromDate || req.query.toDate) {
      violationMatch.evaluatedAt = {};
      if (req.query.fromDate && !Number.isNaN(new Date(req.query.fromDate).getTime())) violationMatch.evaluatedAt.$gte = new Date(req.query.fromDate);
      if (req.query.toDate && !Number.isNaN(new Date(req.query.toDate).getTime())) violationMatch.evaluatedAt.$lt = new Date(req.query.toDate);
    }
    const violationPipeline = [
      ...latestEvaluations,
      { $match: violationMatch },
      { $lookup: { from: "tradingrules", localField: "ruleId", foreignField: "_id", as: "ruleDetails" } },
      { $unwind: { path: "$ruleDetails", preserveNullAndEmptyArrays: true } },
    ];
    if (req.query.severity) violationPipeline.push({ $match: { "ruleDetails.severity": req.query.severity } });
    if (req.query.search?.trim()) violationPipeline.push({ $match: { "ruleDetails.name": { $regex: req.query.search.trim(), $options: "i" } } });
    const [counts, violations, topRules] = await Promise.all([
      RuleEvaluation.aggregate([...latestEvaluations, { $group: { _id: "$status", count: { $sum: 1 } } }]),
      RuleEvaluation.aggregate([
        ...violationPipeline,
        { $sort: { "trade.entryTime": -1, evaluatedAt: -1, createdAt: -1, _id: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
        { $project: { _id: 1, tradeId: { $toString: "$tradeId" }, entryTime: "$trade.entryTime", status: 1, actual: 1, expected: 1, message: 1, evaluatedAt: 1, ruleId: { _id: "$ruleDetails._id", name: "$ruleDetails.name", severity: "$ruleDetails.severity" } } },
      ]),
      RuleEvaluation.aggregate([
        ...latestEvaluations,
        { $match: { status: "violation" } },
        { $group: { _id: "$ruleId", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 5 },
        { $lookup: { from: "tradingrules", localField: "_id", foreignField: "_id", as: "rule" } },
        { $unwind: { path: "$rule", preserveNullAndEmptyArrays: true } },
        { $project: { _id: 0, ruleId: "$_id", count: 1, rule: { name: 1, severity: 1 } } },
      ]),
    ]);
    const violationCount = await RuleEvaluation.aggregate([
      ...violationPipeline,
      { $count: "total" },
    ]);
    const countMap = counts.reduce((map, item) => ({ ...map, [item._id]: item.count }), {});
    const evaluated = (countMap.pass || 0) + (countMap.violation || 0);

    const ruleIds = activeRuleIds;
    const rulesById = new Map(activeRules.map((rule) => [String(rule._id), rule]));
    const performanceTradeQuery = {
      userId: query.userId,
      deleted: { $ne: true },
      tradeStatus: { $in: ["exited", "closed"] },
      execution: { $ne: "missed" },
    };
    if (query.accountId) performanceTradeQuery.accountId = query.accountId;
    if (req.query.strategyId) {
      performanceTradeQuery.strategy = new mongoose.Types.ObjectId(req.query.strategyId);
    }
    if (String(req.query.includeImported).toLowerCase() === "false") performanceTradeQuery.isImported = { $ne: true };
    if (startDate || endDate) {
      performanceTradeQuery.dateTime = {};
      if (startDate) performanceTradeQuery.dateTime.$gte = startDate;
      if (endDate) {
        const inclusiveEnd = new Date(endDate);
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.endDate))) inclusiveEnd.setUTCHours(23, 59, 59, 999);
        performanceTradeQuery.dateTime.$lte = inclusiveEnd;
      }
    }
    const performanceTrades = await Trade.find(performanceTradeQuery)
      .select("_id accountId strategy tradeMode pnl riskAmount tradeResult excursions")
      .lean();
    const latestByTradeRule = new Map();
    if (ruleIds.length && performanceTrades.length) {
      const performanceEvaluations = await RuleEvaluation.find({
        userId: query.userId,
        ...(query.accountId ? { accountId: query.accountId } : {}),
        ruleId: { $in: ruleIds },
        tradeId: { $in: performanceTrades.map((trade) => trade._id) },
      }).sort({ evaluatedAt: -1 }).select("accountId tradeId ruleId status").lean();
      const accountByTrade = new Map(performanceTrades.map((trade) => [String(trade._id), String(trade.accountId)]));
      const tradesById = new Map(performanceTrades.map((trade) => [String(trade._id), trade]));
      for (const evaluation of performanceEvaluations) {
        if (accountByTrade.get(String(evaluation.tradeId)) !== String(evaluation.accountId)) continue;
        const rule = rulesById.get(String(evaluation.ruleId));
        const trade = tradesById.get(String(evaluation.tradeId));
        if (!rule || !trade) continue;
        const scopeApplies = ruleAppliesToTrade(rule, trade);
        const overridden = !ruleHasStrategyScope(rule) && activeRules.some((candidate) =>
          ruleHasStrategyScope(candidate) &&
          ruleAppliesToTrade(candidate, trade) &&
          candidate.ruleType === rule.ruleType &&
          candidate.override);
        if (!scopeApplies || overridden) continue;
        const key = `${evaluation.accountId}:${evaluation.tradeId}:${evaluation.ruleId}`;
        if (!latestByTradeRule.has(key)) latestByTradeRule.set(key, evaluation);
      }
    }
    const violatedRuleIdsByTrade = new Map();
    for (const evaluation of latestByTradeRule.values()) {
      if (evaluation.status === "violation") {
        const tradeKey = String(evaluation.tradeId);
        if (!violatedRuleIdsByTrade.has(tradeKey)) violatedRuleIdsByTrade.set(tradeKey, new Set());
        violatedRuleIdsByTrade.get(tradeKey).add(String(evaluation.ruleId));
      }
    }
    const summarizeTrades = (trades) => {
      const pnlTotal = trades.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0);
      const wins = trades.filter((trade) => Number(trade.pnl) > 0).length;
      const validR = trades.filter((trade) => Number(trade.riskAmount) > 0)
        .map((trade) => Number(trade.pnl || 0) / Number(trade.riskAmount));
      const givebacks = trades
        .filter((trade) => trade.excursions?.mfePnl != null && Number.isFinite(Number(trade.excursions.mfePnl)))
        .map((trade) => Math.max(0, Number(trade.excursions.mfePnl) - (Number(trade.pnl) || 0)));
      return {
        count: trades.length,
        netPnl: Number(pnlTotal.toFixed(2)),
        winRate: trades.length ? Number((wins / trades.length * 100).toFixed(1)) : 0,
        expectancyR: validR.length ? Number((validR.reduce((sum, value) => sum + value, 0) / validR.length).toFixed(2)) : 0,
        avgGiveback: givebacks.length ? Number((givebacks.reduce((sum, value) => sum + value, 0) / givebacks.length).toFixed(2)) : 0,
      };
    };
    const cleanTrades = performanceTrades.filter((trade) => !violatedRuleIdsByTrade.has(String(trade._id)));
    const violatedTrades = performanceTrades.filter((trade) => violatedRuleIdsByTrade.has(String(trade._id)));
    const byRule = activeRules.map((rule) => {
      const ruleTrades = performanceTrades.filter((trade) =>
        violatedRuleIdsByTrade.get(String(trade._id))?.has(String(rule._id)));
      const netPnl = ruleTrades.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0);
      return {
        ruleId: rule._id,
        name: rule.name,
        count: ruleTrades.length,
        violationCount: ruleTrades.length,
        totalNetPnl: Number(netPnl.toFixed(2)),
      };
    });
    return res.json({
      counts: countMap,
      passingChecks: countMap.pass || 0,
      activeViolations: countMap.violation || 0,
      notEvaluable: countMap.not_evaluable || 0,
      complianceRate: evaluated ? Number(((countMap.pass || 0) / evaluated * 100).toFixed(1)) : null,
      violations,
      violationPagination: { total: violationCount[0]?.total || 0, page, limit, totalPages: Math.max(1, Math.ceil((violationCount[0]?.total || 0) / limit)) },
      topRules,
      impactComparison: {
        cleanTrades: summarizeTrades(cleanTrades),
        violatedTrades: summarizeTrades(violatedTrades),
      },
      byRule,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch compliance summary" });
  }
};

module.exports = { listRules, createRule, updateRule, deleteRule, getTradeCompliance, reevaluateTrade, getSummary };
