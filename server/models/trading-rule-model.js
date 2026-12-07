const mongoose = require("mongoose");

const ruleTypesByCategory = {
  risk_management: [
    "max_risk_percent",
    "max_risk_amount",
    "max_daily_loss",
    "max_trades_per_day",
    "required_stop_loss",
    "min_rr",
    "max_consecutive_losses",
    "no_martingale_sizing",
    "custom_condition",
  ],
  strategy_execution: [
    "allowed_directions",
    "allowed_sessions",
    "allowed_time_window",
    "allowed_symbols",
    "custom_condition",
  ],
  custom_condition: ["custom_condition"],
};

const validateRuleCategory = (category, ruleType) =>
  ruleTypesByCategory[category]?.includes(ruleType)
    ? null
    : "Unsupported rule type for category";

const normalizeTimeString = (value) => {
  if (typeof value !== "string") return value;
  const time = value.trim();
  const twentyFourHour = /^(\d{1,2}):([0-5]\d)$/.exec(time);
  if (twentyFourHour) {
    const hour = Number(twentyFourHour[1]);
    return hour <= 23 ? `${String(hour).padStart(2, "0")}:${twentyFourHour[2]}` : value;
  }
  const twelveHour = /^(\d{1,2}):([0-5]\d)\s*(AM|PM)$/i.exec(time);
  if (!twelveHour) return value;
  const hour = Number(twelveHour[1]);
  if (hour < 1 || hour > 12) return value;
  const normalizedHour = (hour % 12) + (twelveHour[3].toUpperCase() === "PM" ? 12 : 0);
  return `${String(normalizedHour).padStart(2, "0")}:${twelveHour[2]}`;
};

const normalizeTimeWindowConfig = (config) => {
  if (!config || typeof config !== "object" || Array.isArray(config)) return config;
  const windows = config.windows === undefined
    ? [{ startTime: config.startTime, endTime: config.endTime }]
    : config.windows;
  const normalizedConfig = { ...config };
  if (Array.isArray(windows)) {
    normalizedConfig.windows = windows.map((window) => {
      if (!window || typeof window !== "object" || Array.isArray(window)) return window;
      return {
        ...window,
        startTime: normalizeTimeString(window.startTime),
        endTime: normalizeTimeString(window.endTime),
      };
    });
  } else {
    normalizedConfig.windows = windows;
  }
  if (config.startTime !== undefined) normalizedConfig.startTime = normalizeTimeString(config.startTime);
  if (config.endTime !== undefined) normalizedConfig.endTime = normalizeTimeString(config.endTime);
  if (Array.isArray(config.daysOfWeek) && config.daysOfWeek.length === 0) {
    normalizedConfig.daysOfWeek = [0, 1, 2, 3, 4, 5, 6];
  }
  return normalizedConfig;
};

const validateRuleConfig = (ruleType, config) => {
  if (!config || typeof config !== "object" || Array.isArray(config)) return "Rule config must be an object.";
  const validNumber = (value, minimum = 0) => Number.isFinite(Number(value)) && Number(value) >= minimum;
  switch (ruleType) {
    case "max_risk_percent": return validNumber(config.maxPercent) ? null : "maxPercent must be a non-negative number.";
    case "max_daily_loss": return validNumber(config.maxLoss) ? null : "maxLoss must be a non-negative number.";
    case "max_trades_per_day": return validNumber(config.maxTrades) ? null : "maxTrades must be a non-negative number.";
    case "min_rr": return validNumber(config.minRatio) ? null : "minRatio must be a non-negative number.";
    case "allowed_directions": return Array.isArray(config.directions) && config.directions.length ? null : "directions must be a non-empty array.";
    case "allowed_sessions": return Array.isArray(config.sessions) && config.sessions.length ? null : "sessions must be a non-empty array.";
    case "max_risk_amount": return validNumber(config.maxAmount) ? null : "maxAmount must be a non-negative number.";
    case "allowed_time_window": {
      Object.assign(config, normalizeTimeWindowConfig(config));
      const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
      const windows = config.windows;
      if (!Array.isArray(windows) || !windows.length || windows.some((window) =>
        !window || typeof window !== "object"
        || !timePattern.test(window.startTime || "")
        || !timePattern.test(window.endTime || ""))) {
        return "windows must contain valid 24-hour startTime and endTime values.";
      }
      if (config.daysOfWeek !== undefined && (!Array.isArray(config.daysOfWeek) || !config.daysOfWeek.length || !config.daysOfWeek.every((day) => Number.isInteger(day) && day >= 0 && day <= 6))) return "daysOfWeek must contain values from 0 to 6.";
      if (config.timezone !== undefined && (typeof config.timezone !== "string" || !config.timezone.trim())) return "timezone must be a non-empty string.";
      return null;
    }
    case "max_consecutive_losses":
      if (!Number.isInteger(Number(config.maxLosses)) || Number(config.maxLosses) < 1) return "maxLosses must be a positive integer.";
      return config.cooldownMinutes === undefined || validNumber(config.cooldownMinutes) ? null : "cooldownMinutes must be a non-negative number.";
    case "no_martingale_sizing": return null;
    case "allowed_symbols": {
      const symbols = config.symbols || config.allowedSymbols;
      return Array.isArray(symbols) && symbols.length && symbols.every((symbol) => typeof symbol === "string" && symbol.trim())
        ? null
        : "symbols must be a non-empty array of non-empty strings.";
    }
    case "custom_condition": {
      const fields = ["riskPercent", "riskAmount", "rr", "symbol", "direction", "session", "confidence", "grade", "tradesToday", "dailyPnl", "consecutiveLosses"];
      const operators = ["<=", ">=", "<", ">", "==", "!=", "in", "not_in", "between"];
      if (!fields.includes(config.field) || !operators.includes(config.operator) || config.value === undefined || config.value === null) return "custom_condition requires a supported field, operator, and value.";
      if (["in", "not_in"].includes(config.operator) && (!Array.isArray(config.value) || !config.value.length || config.value.some((item) => item == null))) return "in and not_in require a non-empty array value.";
      if (config.operator === "between" && (!Array.isArray(config.value) || config.value.length !== 2 || config.value.some((item) => item == null))) return "between requires exactly two values.";
      return null;
    }
    case "required_stop_loss": return null;
    default: return "Unsupported rule type.";
  }
};

const tradingRuleSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    accountId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Account",
      required: true,
      index: true,
    },
    strategyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Strategy",
      default: null,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    category: {
      type: String,
      enum: ["risk_management", "strategy_execution", "custom_condition"],
      required: true,
    },
    ruleType: {
      type: String,
      enum: [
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
      ],
      required: true,
    },
    config: { type: mongoose.Schema.Types.Mixed, required: true },
    evaluationMode: { type: String, enum: ["auto"], default: "auto" },
    tradeScopes: {
      type: [{ type: String, enum: ["live", "backtested", "closed", "open", "missed"] }],
      default: undefined,
    },
    tradeTypeScope: { type: String, enum: ["live", "backtested", "all"], default: "live" },
    strategyIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Strategy" }],
      default: undefined,
    },
    enabled: { type: Boolean, default: true },
    severity: {
      type: String,
      enum: ["info", "warning", "critical"],
      default: "warning",
    },
    enforcementMode: {
      type: String,
      enum: ["warning", "tracking"],
      default: "warning",
    },
    override: { type: Boolean, default: false },
  },
  { timestamps: true },
);

tradingRuleSchema.pre("validate", function validateConfig(next) {
  if (this.evaluationMode === "manual") this.evaluationMode = "auto";
  if (this.ruleType === "allowed_time_window") {
    this.config = normalizeTimeWindowConfig(this.config);
  }
  const categoryError = validateRuleCategory(this.category, this.ruleType);
  if (categoryError) this.invalidate("ruleType", categoryError);
  const error = validateRuleConfig(this.ruleType, this.config);
  if (error) this.invalidate("config", error);
  next();
});

tradingRuleSchema.index({ userId: 1, accountId: 1, enabled: 1 });
tradingRuleSchema.index({ userId: 1, accountId: 1, strategyId: 1, ruleType: 1 });

const TradingRule = mongoose.model("TradingRule", tradingRuleSchema);
TradingRule.validateConfig = validateRuleConfig;
TradingRule.validateCategory = validateRuleCategory;
TradingRule.normalizeTimeWindowConfig = normalizeTimeWindowConfig;

module.exports = TradingRule;
