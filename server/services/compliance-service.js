const mongoose = require("mongoose");
const Account = require("../models/account-model");
const User = require("../models/user-model");
const Strategy = require("../models/strategy-model");
const Trade = require("../models/trade-model");
const TradingRule = require("../models/trading-rule-model");
const RuleEvaluation = require("../models/rule-evaluation-model");
const isDevelopment = process.env.NODE_ENV !== "production";

const complianceDiagnostic = (event, details) => {
  if (isDevelopment) {
    console.info(`[compliance] ${event}`, details);
  }
};

const RULE_TYPES = new Set([
  "max_risk_percent",
  "max_daily_loss",
  "max_trades_per_day",
  "required_stop_loss",
  "min_rr",
  "allowed_directions",
  "allowed_sessions",
  "max_risk_amount",
  "allowed_time_window",
  "max_consecutive_losses",
  "no_martingale_sizing",
  "allowed_symbols",
  "custom_condition",
]);

const dayBounds = (date) => {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
};

const normalizeSymbol = (value) => String(value || "").trim().toUpperCase();
const isMissedTrade = (trade) =>
  String(trade.tradeStatus || trade.status || "").toLowerCase() === "missed" ||
  String(trade.execution || "").toLowerCase() === "missed";
const isClosedTrade = (trade) =>
  ["exited", "closed"].includes(String(trade.tradeStatus || trade.status || "").toLowerCase());
const isLosingTrade = (trade) =>
  Number(trade.pnl) < 0 || String(trade.tradeResult || "").toLowerCase() === "loss";

const getRuleStrategyIds = (rule) => {
  const strategyIds = Array.isArray(rule.strategyIds)
    ? rule.strategyIds.filter(Boolean).map(String)
    : [];
  if (strategyIds.length) return strategyIds;
  return rule.strategyId ? [String(rule.strategyId)] : [];
};

const ruleHasStrategyScope = (rule) => getRuleStrategyIds(rule).length > 0;

const getExistingRules = async ({ userId, accountId }) =>
  TradingRule.find({
    userId,
    ...(accountId ? { accountId } : {}),
    deleted: { $ne: true },
  }).lean();

const getRuleTradeScopes = (rule) => {
  const configuredScopes = Array.isArray(rule.tradeScopes)
    ? rule.tradeScopes.filter(Boolean)
    : [];
  if (configuredScopes.length) return new Set(configuredScopes);
  if (rule.tradeTypeScope === "all") return new Set(["live", "backtested"]);
  return new Set([rule.tradeTypeScope === "backtested" ? "backtested" : "live"]);
};

const ruleTradeScopeApplies = (rule, trade) => {
  const scopes = getRuleTradeScopes(rule);
  if (isMissedTrade(trade)) return scopes.has("missed");

  const tradeMode = String(trade.tradeMode || "live").toLowerCase();
  const modeMatches = tradeMode === "backtest"
    ? scopes.has("backtested")
    : scopes.has("live");
  const status = String(trade.tradeStatus || trade.status || "").toLowerCase();
  const statusMatches = isClosedTrade(trade)
    ? scopes.has("closed")
    : status === "live" && scopes.has("open");
  return modeMatches || statusMatches;
};

const ruleStrategyScopeApplies = (rule, trade) => {
  const strategyIds = getRuleStrategyIds(rule);
  if (!strategyIds.length) return true;
  const strategyId = trade.strategy?._id || trade.strategy;
  return Boolean(strategyId && strategyIds.includes(String(strategyId)));
};

const ruleAppliesToTrade = (rule, trade) =>
  ruleTradeScopeApplies(rule, trade) && ruleStrategyScopeApplies(rule, trade);

const getConsecutiveLosses = (trade, previousTrades) => {
  const entryTime = new Date(trade.entryTime || trade.dateTime).getTime();
  const closed = previousTrades
    .filter((item) => isClosedTrade(item) && !isMissedTrade(item))
    .filter((item) => new Date(item.exitTime || item.dateTime).getTime() < entryTime)
    .sort((a, b) => new Date(b.exitTime || b.dateTime) - new Date(a.exitTime || a.dateTime));
  let count = 0;
  for (const item of closed) {
    if (!isLosingTrade(item)) break;
    count += 1;
  }
  return { count, lastLoss: closed.find(isLosingTrade) || null };
};

const getLocalTimeParts = (date, timezone) => {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(values.weekday);
    return {
      weekday,
      weekdayName: values.weekday,
      hour: values.hour,
      minute: values.minute,
      minutes: Number(values.hour) * 60 + Number(values.minute),
    };
  } catch {
    return null;
  }
};

const evaluateRule = async (rule, trade, account, dailyTrades, previousTrades, user) => {
  const config = rule.config || {};
  const number = (value) => value === undefined || value === null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
  const violation = (actual, expected, message) => ({ status: "violation", actual, expected, message });
  const pass = (actual, expected, message) => ({ status: "pass", actual, expected, message });
  const notEvaluable = (message) => ({ status: "not_evaluable", actual: null, expected: null, message });
  const scopedDailyTrades = dailyTrades.filter((item) => ruleTradeScopeApplies(rule, item));
  const { count: consecutiveLosses, lastLoss } = getConsecutiveLosses(trade, previousTrades);
  const getField = (field) => ({
    riskPercent: trade.riskPercent,
    riskAmount: trade.riskAmount,
    rr: trade.rr,
    symbol: trade.symbol,
    direction: trade.tradeDirection,
    session: trade.session,
    confidence: trade.tradeConfidence ?? trade.confidence,
    grade: trade.tradeGrade,
    tradesToday: scopedDailyTrades.length,
    dailyPnl: scopedDailyTrades.reduce((sum, item) => sum + (Number(item.pnl) || 0), 0),
    consecutiveLosses,
  })[field];

  switch (rule.ruleType) {
    case "max_risk_percent": {
      const actual = number(trade.riskPercent);
      const expected = number(config.maxPercent);
      const riskAmount = number(trade.riskAmount);
      if (actual === null || riskAmount === null || expected === null || expected < 0) {
        return notEvaluable("Risk percentage, risk amount, or rule limit is missing.");
      }
      return actual <= expected
        ? pass(actual, expected, `Risk ${actual}% is within the ${expected}% limit.`)
        : violation(actual, expected, `Risk ${actual}% exceeds the ${expected}% limit.`);
    }
    case "max_daily_loss": {
      const expected = number(config.maxLoss);
      if (expected === null || expected < 0) return notEvaluable("Daily loss limit is missing.");
      const loss = scopedDailyTrades.reduce((sum, item) => sum + Math.min(0, number(item.pnl) || 0), 0);
      const actual = Math.abs(loss);
      return actual <= expected
        ? pass(actual, expected, `Daily loss ${actual} is within the ${expected} limit.`)
        : violation(actual, expected, `Daily loss ${actual} exceeds the ${expected} limit.`);
    }
    case "max_trades_per_day": {
      const expected = number(config.maxTrades);
      if (expected === null || expected < 0) return notEvaluable("Daily trade limit is missing.");
      const actual = scopedDailyTrades.length;
      return actual <= expected
        ? pass(actual, expected, `${actual} trades is within the daily limit of ${expected}.`)
        : violation(actual, expected, `${actual} trades exceeds the daily limit of ${expected}.`);
    }
    case "required_stop_loss": {
      const actual = Number.isFinite(Number(trade.stoplossPrice)) && Number(trade.stoplossPrice) > 0;
      return actual ? pass(true, true, "A stop-loss is recorded.") : violation(false, true, "This trade has no valid stop-loss.");
    }
    case "min_rr": {
      const actual = number(trade.rr);
      const expected = number(config.minRatio);
      if (actual === null || expected === null || expected < 0) return notEvaluable("Risk-to-reward ratio or rule limit is missing.");
      return actual >= expected
        ? pass(actual, expected, `R:R ${actual} meets the ${expected} minimum.`)
        : violation(actual, expected, `R:R ${actual} is below the ${expected} minimum.`);
    }
    case "allowed_directions": {
      const expected = Array.isArray(config.directions) ? config.directions.map(String) : [];
      if (!expected.length || !trade.tradeDirection) return notEvaluable("Allowed directions or trade direction is missing.");
      return expected.map((value) => value.toLowerCase()).includes(String(trade.tradeDirection).toLowerCase())
        ? pass(trade.tradeDirection, expected, "Trade direction is allowed.")
        : violation(trade.tradeDirection, expected, "Trade direction is not allowed.");
    }
    case "allowed_sessions": {
      const expected = Array.isArray(config.sessions) ? config.sessions.map(String) : [];
      if (!expected.length || !trade.session) return notEvaluable("Allowed sessions or trade session is missing.");
      return expected.map((value) => value.toLowerCase()).includes(String(trade.session).toLowerCase())
        ? pass(trade.session, expected, "Trading session is allowed.")
        : violation(trade.session, expected, "Trading session is not allowed.");
    }
    case "max_risk_amount": {
      const actual = number(trade.riskAmount);
      const expected = number(config.maxAmount);
      if (actual === null || expected === null || expected < 0) return notEvaluable("Risk amount or fixed currency limit is missing.");
      return actual <= expected
        ? pass(actual, expected, `Risk amount ${actual} is within the ${expected} limit.`)
        : violation(actual, expected, `Risk amount ${actual} exceeds the ${expected} limit.`);
    }
    case "allowed_time_window": {
      const entryTime = trade.entryTime && new Date(trade.entryTime);
      if (!entryTime || Number.isNaN(entryTime.getTime())) return notEvaluable("Trade entry time is missing.");
      const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
      const windows = Array.isArray(config.windows)
        ? config.windows
        : [{ startTime: config.startTime, endTime: config.endTime }];
      if (!windows.length || windows.some((window) =>
        !window || !timePattern.test(window.startTime || "") || !timePattern.test(window.endTime || ""))) {
        return notEvaluable("One or more allowed time windows are missing or invalid.");
      }
      const timezone = config.timezone || account.timezone || account.timeZone || user?.timezone || user?.timeZone || "UTC";
      const local = getLocalTimeParts(entryTime, timezone);
      if (!local) return notEvaluable(`Timezone "${timezone}" is invalid.`);
      const days = Array.isArray(config.daysOfWeek) ? config.daysOfWeek : null;
      if (days && (!days.length || !days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6))) {
        return notEvaluable("Allowed days of week must contain values from 0 to 6.");
      }
      const insideWindow = windows.some(({ startTime, endTime }) => {
        const startMinutes = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3));
        const endMinutes = Number(endTime.slice(0, 2)) * 60 + Number(endTime.slice(3));
        return startMinutes <= endMinutes
          ? local.minutes >= startMinutes && local.minutes < endMinutes
          : local.minutes >= startMinutes || local.minutes < endMinutes;
      });
      const dayAllowed = !days || days.includes(local.weekday);
      const actual = `${local.weekdayName} ${local.hour}:${local.minute} (${timezone})`;
      const expected = `${windows.map(({ startTime, endTime }) => `${startTime}–${endTime}`).join(", ")} (${timezone})`;
      return insideWindow && dayAllowed
        ? pass(actual, expected, "Trade entry is within the allowed time window.")
        : violation(actual, expected, "Trade entry is outside the allowed time window.");
    }
    case "max_consecutive_losses": {
      const maxLosses = number(config.maxLosses);
      if (maxLosses === null || maxLosses < 1) return notEvaluable("Maximum consecutive losses is missing or invalid.");
      const lastLossTime = lastLoss && new Date(lastLoss.exitTime || lastLoss.dateTime).getTime();
      const cooldownMinutes = number(config.cooldownMinutes);
      const entryTime = new Date(trade.entryTime || trade.dateTime).getTime();
      const withinCooldown = cooldownMinutes > 0 && Number.isFinite(lastLossTime) &&
        entryTime >= lastLossTime && entryTime - lastLossTime <= cooldownMinutes * 60000;
      const actual = { consecutiveLosses, withinCooldown };
      return consecutiveLosses >= maxLosses || withinCooldown
        ? violation(actual, { maxLosses, cooldownMinutes: cooldownMinutes || null }, "Trade entered during a consecutive-loss limit or cooldown.")
        : pass(actual, { maxLosses, cooldownMinutes: cooldownMinutes || null }, "Consecutive-loss and cooldown limits are clear.");
    }
    case "no_martingale_sizing": {
      if (!lastLoss) return pass(null, null, "No preceding closed losing trade exists.");
      const comparisons = [
        ["riskAmount", number(trade.riskAmount), number(lastLoss.riskAmount)],
        ["riskPercent", number(trade.riskPercent), number(lastLoss.riskPercent)],
      ].filter(([, actual, expected]) => actual !== null && expected !== null);
      if (!comparisons.length) return notEvaluable("Current or preceding losing-trade risk is missing.");
      const exceeded = comparisons.some(([, actual, expected]) => actual > expected);
      return exceeded
        ? violation(Object.fromEntries(comparisons.map(([key, actual]) => [key, actual])), Object.fromEntries(comparisons.map(([key, , expected]) => [key, expected])), "Risk sizing exceeds the immediately preceding closed losing trade.")
        : pass(Object.fromEntries(comparisons.map(([key, actual]) => [key, actual])), Object.fromEntries(comparisons.map(([key, , expected]) => [key, expected])), "Risk sizing does not exceed the immediately preceding closed losing trade.");
    }
    case "allowed_symbols": {
      const configuredSymbols = config.symbols || config.allowedSymbols;
      const expected = Array.isArray(configuredSymbols) ? configuredSymbols.map(normalizeSymbol) : [];
      if (!expected.length || !trade.symbol) return notEvaluable("Allowed symbols or trade symbol is missing.");
      const actual = normalizeSymbol(trade.symbol);
      return expected.includes(actual)
        ? pass(actual, expected, "Trade symbol is allowed.")
        : violation(actual, expected, "Trade symbol is not allowed.");
    }
    case "custom_condition": {
      const { field, operator, value } = config;
      const actual = getField(field);
      if (actual === undefined || actual === null || actual === "") return notEvaluable(`Trade value for "${field}" is missing.`);
      const compare = (left, right) => {
        if (typeof left === "number" || (typeof left === "string" && left.trim() !== "" && Number.isFinite(Number(left)))) {
          return Number(left) - Number(right);
        }
        return String(left).toLowerCase().localeCompare(String(right).toLowerCase());
      };
      let matched;
      switch (operator) {
        case "<=": matched = compare(actual, value) <= 0; break;
        case ">=": matched = compare(actual, value) >= 0; break;
        case "<": matched = compare(actual, value) < 0; break;
        case ">": matched = compare(actual, value) > 0; break;
        case "==": matched = compare(actual, value) === 0; break;
        case "!=": matched = compare(actual, value) !== 0; break;
        case "in": matched = Array.isArray(value) && value.some((item) => compare(actual, item) === 0); break;
        case "not_in": matched = Array.isArray(value) && !value.some((item) => compare(actual, item) === 0); break;
        case "between": matched = Array.isArray(value) && value.length === 2 && compare(actual, value[0]) >= 0 && compare(actual, value[1]) <= 0; break;
        default: return notEvaluable("Custom condition operator is unsupported.");
      }
      return matched
        ? pass(actual, { operator, value }, "Trade meets the custom condition.")
        : violation(actual, { operator, value }, "Trade does not meet the custom condition.");
    }
    default:
      return notEvaluable("This rule type is not supported.");
  }
};

const getApplicableRules = async ({ userId, accountId, strategyId }) => {
  const existingRules = await getExistingRules({ userId, accountId });
  const enabledRules = existingRules.filter((rule) => rule.enabled);
  const rules = enabledRules.filter((rule) => {
    const strategyIds = getRuleStrategyIds(rule);
    return !strategyIds.length || (strategyId && strategyIds.includes(String(strategyId)));
  });
  const strategyRules = rules.filter((rule) =>
    ruleHasStrategyScope(rule) && rule.override);
  const overriddenTypes = new Set(strategyRules.filter((rule) => rule.override).map((rule) => rule.ruleType));
  const applicableRules = rules.filter((rule) =>
    ruleHasStrategyScope(rule) || !overriddenTypes.has(rule.ruleType));
  complianceDiagnostic("rules-resolved", {
    accountId: String(accountId),
    strategyId: strategyId ? String(strategyId) : null,
    enabledRuleCount: rules.length,
    applicableRuleCount: applicableRules.length,
  });
  return applicableRules;
};

const formatExpectedValue = (value) => {
  if (Array.isArray(value)) return value.map(formatExpectedValue).join(", ");
  if (value && typeof value === "object") {
    if (Object.prototype.hasOwnProperty.call(value, "operator")
      && Object.prototype.hasOwnProperty.call(value, "value")) {
      return `${formatExpectedValue(value.operator)} ${formatExpectedValue(value.value)}`;
    }
    const entries = Object.entries(value);
    return entries.length
      ? entries.map(([key, nestedValue]) => `${key}: ${formatExpectedValue(nestedValue)}`).join("; ")
      : JSON.stringify(value);
  }
  return value;
};

const evaluateTradeRules = async (tradeInput, userId, accountId) => {
  const isTradeDocument = tradeInput &&
    typeof tradeInput === "object" &&
    !(tradeInput instanceof mongoose.Types.ObjectId) &&
    tradeInput._id;
  const tradeId = isTradeDocument ? tradeInput._id : tradeInput;
  if (!mongoose.Types.ObjectId.isValid(tradeId)) throw new Error("Invalid trade id");
  const trade = isTradeDocument
    ? tradeInput
    : await Trade.findOne({ _id: tradeId, userId, ...(accountId ? { accountId } : {}), deleted: { $ne: true } }).lean();
  if (!trade || String(trade.userId) !== String(userId) || (accountId && String(trade.accountId) !== String(accountId))) throw new Error("Trade not found");
  const strategyId = trade.strategy?._id || trade.strategy;
  const account = await Account.findOne({ _id: trade.accountId, userId }).lean();
  if (!account) throw new Error("Account not found");
  if (strategyId && !(await Strategy.exists({ _id: strategyId, accountId: trade.accountId, userId }))) {
    throw new Error("Trade strategy does not belong to its account");
  }

  const { start, end } = dayBounds(trade.entryTime || trade.dateTime);
  const dailyTrades = await Trade.find({
    userId,
    accountId: trade.accountId,
    deleted: { $ne: true },
    dateTime: { $gte: start, $lt: end },
  }).lean();
  const previousTrades = await Trade.find({
    userId,
    accountId: trade.accountId,
    deleted: { $ne: true },
    tradeStatus: { $in: ["exited", "closed"] },
  }).lean();
  const [rules, user] = await Promise.all([
    getApplicableRules({ userId, accountId: trade.accountId, strategyId }),
    User.findById(userId).select("timezone timeZone").lean(),
  ]);
  const applicableRules = rules.filter((rule) => ruleAppliesToTrade(rule, trade));
  const excludedRuleIds = rules
    .filter((rule) => !applicableRules.includes(rule))
    .map((rule) => rule._id);
  if (excludedRuleIds.length) {
    await RuleEvaluation.updateMany(
      { userId, accountId: trade.accountId, tradeId: trade._id, ruleId: { $in: excludedRuleIds } },
      {
        $set: {
          status: "not_evaluable",
          message: "Rule scope does not apply to this trade.",
          evaluatedAt: new Date(),
        },
      },
    );
  }
  complianceDiagnostic("trade-start", {
    tradeId: String(trade._id),
    accountId: String(trade.accountId),
    trigger: "evaluateTradeRules",
    riskPercent: trade.riskPercent,
    riskAmount: trade.riskAmount,
    ruleCount: applicableRules.length,
  });
  const revision = `${String(trade.lastModifiedAt || trade.updatedAt || trade.createdAt || trade._id)}:${applicableRules
    .map((rule) => `${rule._id}:${rule.updatedAt?.toISOString?.() || rule.updatedAt || ""}`)
    .join("|")}`;
  const evaluations = [];

  for (const rule of applicableRules) {
    const result = await evaluateRule(rule, trade, account, dailyTrades, previousTrades, user);
    complianceDiagnostic("rule-result", {
      tradeId: String(trade._id),
      ruleId: String(rule._id),
      ruleType: rule.ruleType,
      actual: result.actual,
      expected: result.expected,
      status: result.status,
    });
    try {
      const evaluation = await RuleEvaluation.findOneAndUpdate(
        { ruleId: rule._id, tradeId: trade._id, revision },
        {
          userId,
          accountId: trade.accountId,
          ruleId: rule._id,
          tradeId: trade._id,
          revision,
          ...result,
          expected: formatExpectedValue(result.expected),
          ruleSnapshot: rule,
          evaluatedAt: new Date(),
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ).lean();
      complianceDiagnostic("evaluation-persisted", {
        tradeId: String(trade._id),
        ruleId: String(rule._id),
        evaluationId: String(evaluation._id),
      });
      evaluations.push(evaluation);
    } catch (error) {
      complianceDiagnostic("evaluation-persistence-failed", {
        tradeId: String(trade._id),
        ruleId: String(rule._id),
        error: error.message,
      });
      throw error;
    }
  }
  return evaluations;
};

const evaluateTradeCompliance = async ({ userId, tradeId, accountId }) =>
  evaluateTradeRules(tradeId, userId, accountId);

const evaluateAccountCompliance = async ({ userId, accountId }) => {
  const trades = await Trade.find({
    userId,
    accountId,
    deleted: { $ne: true },
  }).select("_id").lean();

  for (const trade of trades) {
    await evaluateTradeCompliance({ userId, tradeId: trade._id });
  }
};

const reevaluateAffectedDay = async ({ userId, accountId, date }) => {
  const { start, end } = dayBounds(date);
  const trades = await Trade.find({
    userId,
    accountId,
    deleted: { $ne: true },
    dateTime: { $gte: start, $lt: end },
  }).select("_id").lean();

  for (const trade of trades) {
    await evaluateTradeCompliance({ userId, tradeId: trade._id });
  }
};

module.exports = {
  RULE_TYPES,
  evaluateTradeRules,
  evaluateTradeCompliance,
  evaluateAccountCompliance,
  reevaluateAffectedDay,
  ruleAppliesToTrade,
  ruleHasStrategyScope,
  getApplicableRules,
  getExistingRules,
};
