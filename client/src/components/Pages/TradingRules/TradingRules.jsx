import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../../store/Auth";
import { AccountContext } from "../../../context/AccountContext";
import { API_BASE_URL } from "../../../config/api";
import { TradeHistoryTradeModal } from "../TradeHistory/TradeHistoryTradeModal";
import { ConfirmationModal } from "../../modals/ConfirmationModal/ConfirmationModal";
import { toastHelper } from "../../../utils/toastHelper";
import { FaTrash } from "react-icons/fa";
import {
  tradeConfidenceRange,
  tradeDirectionOptions,
  tradeGradeOptions,
  tradeSessionOptions,
} from "../AddTrade/tradeOptions";
import styles from "./TradingRules.module.css";

const initialForm = {
  name: "Maximum risk per trade (%)",
  description: "",
  category: "risk_management",
  ruleType: "max_risk_percent",
  config: { maxPercent: 1 },
  tradeScopes: ["live"],
  severity: "warning",
  enforcementMode: "warning",
  strategyIds: [],
  override: false,
  enabled: true,
};

const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const normalizeTimeString = (value) => {
  const time = String(value || "").trim();
  const twentyFourHour = /^(\d{1,2}):([0-5]\d)$/.exec(time);
  if (twentyFourHour) {
    const hour = Number(twentyFourHour[1]);
    return hour <= 23 ? `${String(hour).padStart(2, "0")}:${twentyFourHour[2]}` : "";
  }
  const twelveHour = /^(\d{1,2}):([0-5]\d)\s*(AM|PM)$/i.exec(time);
  if (!twelveHour) return "";
  const hour = Number(twelveHour[1]);
  if (hour < 1 || hour > 12) return "";
  const normalizedHour = (hour % 12) + (twelveHour[3].toUpperCase() === "PM" ? 12 : 0);
  return `${String(normalizedHour).padStart(2, "0")}:${twelveHour[2]}`;
};
const timezoneOptions = [...new Set([
  browserTimezone,
  "UTC",
  "America/New_York",
  "Europe/London",
  "Asia/Kolkata",
  "Asia/Tokyo",
  "Australia/Sydney",
])];
const weekDays = [
  { label: "Mon", value: 1 },
  { label: "Tue", value: 2 },
  { label: "Wed", value: 3 },
  { label: "Thu", value: 4 },
  { label: "Fri", value: 5 },
  { label: "Sat", value: 6 },
  { label: "Sun", value: 0 },
];
const customFields = [
  ["riskPercent", "Risk percent"],
  ["riskAmount", "Risk amount"],
  ["rr", "Risk-to-reward"],
  ["symbol", "Symbol"],
  ["direction", "Direction"],
  ["session", "Session"],
  ["confidence", "Confidence"],
  ["grade", "Grade"],
  ["tradesToday", "Trades today"],
  ["dailyPnl", "Daily P&L"],
  ["consecutiveLosses", "Consecutive losses"],
];
const numericCustomFields = [
  "riskPercent",
  "riskAmount",
  "rr",
  "confidence",
  "tradesToday",
  "dailyPnl",
  "consecutiveLosses",
];
const numericCustomOperators = ["<=", ">=", "<", ">", "==", "!="];
const categoricalCustomOperators = ["==", "!=", "in", "not_in"];
const fixedCustomFieldOptions = {
  direction: tradeDirectionOptions,
  session: tradeSessionOptions,
  grade: tradeGradeOptions.map(({ value }) => ({ value, label: value })),
};
const customFieldInputConfig = {
  riskPercent: { type: "number", step: "0.1", min: 0, placeholder: "e.g., 1" },
  riskAmount: { type: "number", step: "0.01", min: 0, placeholder: "e.g., 100" },
  rr: { type: "number", step: "0.1", min: 0, placeholder: "e.g., 2" },
  symbol: { type: "text", placeholder: "e.g., EURUSD, GBPUSD" },
  confidence: {
    type: "number",
    step: tradeConfidenceRange.step,
    min: tradeConfidenceRange.min,
    max: tradeConfidenceRange.max,
    placeholder: "e.g., 70",
  },
  tradesToday: { type: "number", step: "1", min: 0, placeholder: "e.g., 3" },
  dailyPnl: { type: "number", step: "0.01", placeholder: "e.g., -200" },
  consecutiveLosses: { type: "number", step: "1", min: 0, placeholder: "e.g., 2" },
};
const tradeScopeOptions = [
  ["live", "Live"],
  ["backtested", "Backtested"],
  ["closed", "Closed"],
  ["open", "Open"],
  ["missed", "Missed"],
];
const allTradeScopeValues = tradeScopeOptions.map(([value]) => value);
const customOperatorsForField = (field) =>
  numericCustomFields.includes(field) ? numericCustomOperators : categoricalCustomOperators;
const defaultCustomOperator = (field) =>
  numericCustomFields.includes(field) ? "<=" : "==";
const formatEvaluationValue = (value) => {
  if (Array.isArray(value)) return value.map(formatEvaluationValue).join(", ");
  if (value && typeof value === "object") {
    if (Object.prototype.hasOwnProperty.call(value, "operator")
      && Object.prototype.hasOwnProperty.call(value, "value")) {
      return `${formatEvaluationValue(value.operator)} ${formatEvaluationValue(value.value)}`;
    }
    const entries = Object.entries(value);
    return entries.length
      ? entries.map(([key, nestedValue]) => `${key}: ${formatEvaluationValue(nestedValue)}`).join("; ")
      : JSON.stringify(value);
  }
  return value == null ? "—" : String(value);
};

const getInitialConfig = (ruleType) => {
  if (ruleType === "max_risk_percent") return { maxPercent: 1 };
  if (ruleType === "allowed_time_window") {
    return {
      windows: [{ startTime: "", endTime: "" }],
      timezone: browserTimezone,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    };
  }
  if (ruleType === "max_consecutive_losses") return { maxLosses: 3 };
  if (ruleType === "allowed_symbols") return { symbols: [] };
  if (ruleType === "custom_condition") return { field: "riskPercent", operator: "<=", value: "" };
  return {};
};

const typeLabels = {
  max_risk_percent: "Maximum risk per trade (%)",
  max_daily_loss: "Maximum daily loss",
  max_trades_per_day: "Maximum trades per day",
  required_stop_loss: "Required stop-loss",
  min_rr: "Minimum risk-to-reward",
  allowed_directions: "Allowed trade directions",
  allowed_sessions: "Allowed trading sessions",
  allowed_time_window: "Allowed time window",
  max_consecutive_losses: "Maximum consecutive losses",
  max_risk_amount: "Maximum risk amount",
  no_martingale_sizing: "No martingale sizing",
  allowed_symbols: "Allowed symbols",
  custom_condition: "Custom condition",
};

const getAutoRuleName = (ruleType, config = {}) => {
  if (ruleType !== "custom_condition") return typeLabels[ruleType] || "";
  const fieldLabel = customFields.find(([field]) => field === config.field)?.[1] || config.field || "";
  const value = Array.isArray(config.value) ? config.value.join(", ") : config.value;
  return [fieldLabel, config.operator, value].filter((part) => part !== undefined && part !== null && String(part).trim()).join(" ");
};

const typeConfig = {
  max_risk_percent: { key: "maxPercent", label: "Maximum percentage", type: "number", step: "0.1", min: 0, placeholder: "e.g., 1" },
  max_daily_loss: { key: "maxLoss", label: "Maximum loss in account currency", type: "number", step: "0.01", min: 0, placeholder: "e.g., 200" },
  max_trades_per_day: { key: "maxTrades", label: "Maximum trades", type: "number", step: "1", min: 0, placeholder: "e.g., 3" },
  min_rr: { key: "minRatio", label: "Minimum R:R", type: "number", step: "0.1", min: 0, placeholder: "e.g., 2" },
  max_risk_amount: { key: "maxAmount", label: "Maximum risk amount", type: "number", step: "0.01", min: 0, placeholder: "e.g., 100" },
};

export const TradingRules = () => {
  const { authorizationToken } = useAuth();
  const navigate = useNavigate();
  const { accountDetails } = useContext(AccountContext);
  const [rules, setRules] = useState([]);
  const [strategies, setStrategies] = useState([]);
  const [summary, setSummary] = useState(null);
  const [rulePagination, setRulePagination] = useState({ total: 0, totalPages: 1 });
  const [form, setForm] = useState(initialForm);
  const lastAutoGeneratedName = useRef(initialForm.name);
  const [advancedScopeOpen, setAdvancedScopeOpen] = useState(false);
  const [strategySearch, setStrategySearch] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [filters, setFilters] = useState({ category: "", enabled: "", severity: "", search: "" });
  const [rulePage, setRulePage] = useState(1);
  const [violationPage, setViolationPage] = useState(1);
  const [violationFilters, setViolationFilters] = useState({ search: "", severity: "", ruleId: "", fromDate: "", toDate: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const batchSize = 5;
  const violationBatchSize = 3;
  const [selectedTrade, setSelectedTrade] = useState(null);
  const [tradeLoading, setTradeLoading] = useState(false);
  const [ruleToDelete, setRuleToDelete] = useState(null);
  const [ruleToDisable, setRuleToDisable] = useState(null);
  const [limitReached, setLimitReached] = useState(false);

  const accountId = accountDetails?._id;
  const request = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", Authorization: authorizationToken, ...(options.headers || {}) },
    });
    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await response.json()
      : { message: `The API returned an unexpected response (${response.status}). Check that the backend is running and VITE_API_URL points to it.` };
    if (!response.ok) {
      const error = new Error(data.message || "Request failed");
      error.code = data.code;
      throw error;
    }
    return data;
  }, [authorizationToken]);

  const load = useCallback(async (resetPagination = false) => {
    if (!accountId) return;
    const currentRulePage = resetPagination ? 1 : rulePage;
    const currentViolationPage = resetPagination ? 1 : violationPage;
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ accountId, page: currentRulePage, limit: batchSize });
      Object.entries(filters).forEach(([key, value]) => value && query.set(key, value));
      const violationQuery = new URLSearchParams({ accountId, violationPage: currentViolationPage, violationLimit: violationBatchSize });
      Object.entries(violationFilters).forEach(([key, value]) => value && violationQuery.set(key, value));
      const [ruleData, summaryData, strategyData] = await Promise.all([
        request(`/compliance/rules?${query}`),
        request(`/compliance/summary?${violationQuery}`),
        request("/strategy"),
      ]);
      const nextRules = Array.isArray(ruleData) ? ruleData : (ruleData.rules || []);
      setRules((current) => currentRulePage === 1
        ? nextRules
        : [...current, ...nextRules.filter((rule) => !current.some((item) => item._id === rule._id))]);
      setRulePagination({
        total: Array.isArray(ruleData) ? nextRules.length : (ruleData.total || 0),
        totalPages: Array.isArray(ruleData) ? 1 : (ruleData.totalPages || 1),
      });
      setSummary((current) => ({
        ...(summaryData || {}),
        violations: currentViolationPage === 1
          ? (summaryData?.violations || [])
          : [...(current?.violations || []), ...(summaryData?.violations || []).filter((item) => !current?.violations?.some((existing) => existing._id === item._id))],
      }));
      setStrategies(strategyData);
    } catch (error) {
      setError(error.message);
      toastHelper.error(error.message);
    } finally {
      setLoading(false);
    }
  }, [accountId, filters, rulePage, violationFilters, violationPage, request]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    setRulePage(1);
    setRules([]);
  }, [filters]);
  useEffect(() => {
    setViolationPage(1);
    setSummary((current) => current ? { ...current, violations: [] } : current);
  }, [violationFilters]);

  const configField = typeConfig[form.ruleType];
  const configValue = configField
    ? Array.isArray(form.config[configField.key]) ? form.config[configField.key].join(", ") : (form.config[configField.key] ?? "")
    : "";
  const categoryTypes = useMemo(
    () => {
      if (form.category === "risk_management") {
        return ["max_risk_percent", "max_daily_loss", "max_trades_per_day", "required_stop_loss", "min_rr", "max_risk_amount", "max_consecutive_losses", "no_martingale_sizing"];
      }
      if (form.category === "strategy_execution") {
        return ["allowed_directions", "allowed_sessions", "allowed_time_window", "allowed_symbols"];
      }
      return [];
    },
    [form.category],
  );
  const ruleImpactById = new Map((summary?.byRule || []).map((impact) => [String(impact.ruleId), impact]));
  const ruleViolationCountById = new Map((summary?.topRules || []).map((rule) => [String(rule.ruleId), rule.count]));
  const hasRuleFilters = Object.values(filters).some(Boolean);
  const hasViolationFilters = Object.values(violationFilters).some(Boolean);

  const resetForm = () => {
    setForm(initialForm);
    lastAutoGeneratedName.current = initialForm.name;
    setStrategySearch("");
    setEditingId(null);
    setAdvancedScopeOpen(false);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (!form.name.trim()) return toastHelper.error("Rule name is required");
    const config = { ...form.config };
    if (configField) {
      config[configField.key] = Number(configValue);
    }
    if (form.ruleType === "allowed_time_window") {
      config.windows = (Array.isArray(config.windows) && config.windows.length
        ? config.windows
        : [{ startTime: "", endTime: "" }])
        .map(({ startTime, endTime }) => ({
          startTime: normalizeTimeString(startTime),
          endTime: normalizeTimeString(endTime),
        }));
      config.daysOfWeek = (Array.isArray(config.daysOfWeek) && config.daysOfWeek.length
        ? config.daysOfWeek
        : weekDays.map(({ value }) => value)).map(Number);
    }
    if (form.ruleType === "max_consecutive_losses") {
      config.maxLosses = Number(config.maxLosses);
      if (config.cooldownMinutes === "" || config.cooldownMinutes == null) delete config.cooldownMinutes;
      else config.cooldownMinutes = Number(config.cooldownMinutes);
    }
    if (form.ruleType === "allowed_symbols") {
      config.symbols = String(config.symbolsInput || "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      delete config.symbolsInput;
    }
    if (form.ruleType === "custom_condition") {
      if (["in", "not_in"].includes(config.operator)) {
        config.value = Array.isArray(config.value)
          ? config.value
          : String(config.value || "").split(",").map((value) => value.trim()).filter(Boolean);
      }
      if (numericCustomFields.includes(config.field) && config.value !== "") {
        config.value = Number(config.value);
      }
    }
    try {
      const category = form.category === "custom_condition" ? "custom_condition" : form.category;
      const ruleType = category === "custom_condition" ? "custom_condition" : form.ruleType;
      await request(editingId ? `/compliance/rules/${editingId}` : "/compliance/rules", {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify({ ...form, enabled: editingId ? form.enabled : true, category, ruleType, accountId, config }),
      });
      toastHelper.success(editingId ? "Rule updated" : "Rule created");
      resetForm();
      setRulePage(1);
      await load();
    } catch (error) {
      setLimitReached(error.code === "ACTIVE_RULE_LIMIT_REACHED");
      toastHelper.error(error.message);
    }
  };

  const edit = (rule) => {
    setEditingId(rule._id);
    const formRule = { ...rule };
    delete formRule.evaluationMode;
    delete formRule.tradeTypeScope;
    delete formRule.strategyId;
    const config = {
      ...getInitialConfig(rule.ruleType),
      ...(rule.config || {}),
      ...(rule.ruleType === "allowed_time_window"
        ? {
      windows: (Array.isArray(rule.config?.windows) && rule.config.windows.length
            ? rule.config.windows
        : [{ startTime: rule.config?.startTime || "", endTime: rule.config?.endTime || "" }])
        .map((window) => ({
          startTime: normalizeTimeString(window.startTime),
          endTime: normalizeTimeString(window.endTime),
        })),
        }
        : {}),
      ...(rule.ruleType === "allowed_symbols"
        ? { symbolsInput: (rule.config?.symbols || rule.config?.allowedSymbols || []).join(", ") }
        : {}),
    };
    lastAutoGeneratedName.current = getAutoRuleName(rule.ruleType, config);
    setStrategySearch("");
    setForm({
      ...formRule,
      category: rule.ruleType === "custom_condition" ? "custom_condition" : rule.category,
      tradeScopes: rule.tradeScopes?.length
        ? rule.tradeScopes
        : rule.tradeTypeScope === "all"
          ? ["live", "backtested"]
          : [rule.tradeTypeScope || "live"],
      strategyIds: (rule.strategyIds?.length
        ? rule.strategyIds
        : rule.strategyId ? [rule.strategyId] : [])
        .map((strategy) => typeof strategy === "object" ? strategy._id : strategy)
        .filter(Boolean),
      config,
    });
  };

  const updateConfigs = (updates) => {
    const nextConfig = { ...form.config, ...updates };
    const shouldUpdateName = form.ruleType === "custom_condition"
      && form.name === lastAutoGeneratedName.current;
    const autoName = shouldUpdateName
      ? getAutoRuleName(form.ruleType, nextConfig)
      : null;
    if (autoName !== null) lastAutoGeneratedName.current = autoName;
    setForm((current) => ({
      ...current,
      config: { ...current.config, ...updates },
      ...(autoName !== null ? { name: autoName } : {}),
    }));
  };

  const updateConfig = (key, value) => updateConfigs({ [key]: value });

  const updateTimeWindow = (index, key, value) => {
    const windows = (form.config.windows || []).map((window, windowIndex) =>
      windowIndex === index ? { ...window, [key]: normalizeTimeString(value) } : window);
    updateConfig("windows", windows);
  };

  const addTimeWindow = () => updateConfig("windows", [
    ...(form.config.windows || []),
    { startTime: "", endTime: "" },
  ]);

  const removeTimeWindow = (index) => updateConfig("windows",
    (form.config.windows || []).filter((_, windowIndex) => windowIndex !== index));

  const changeConditionField = (field) => {
    updateConfigs({
      field,
      operator: defaultCustomOperator(field),
      value: "",
    });
  };

  const changeConditionOperator = (operator) => {
    let value = form.config.value;
    if (["in", "not_in"].includes(operator)) {
      value = Array.isArray(value) ? value : value === "" || value == null ? [] : [value];
    } else if (Array.isArray(value)) {
      value = value[0] || "";
    }
    updateConfigs({ operator, value });
  };

  const changeRuleType = (ruleType, category = form.category) => {
    const config = getInitialConfig(ruleType);
    const autoName = getAutoRuleName(ruleType, config);
    const shouldUpdateName = form.name === lastAutoGeneratedName.current;
    if (shouldUpdateName) lastAutoGeneratedName.current = autoName;
    setForm((current) => {
      return {
        ...current,
        category,
        ruleType,
        config,
        ...(shouldUpdateName ? { name: autoName } : {}),
      };
    });
  };

  const toggleTradeScope = (scope) => {
    setForm((current) => {
      const selectedScopes = current.tradeScopes.includes("all")
        ? allTradeScopeValues
        : current.tradeScopes;
      const tradeScopes = selectedScopes.includes(scope)
        ? selectedScopes.filter((selected) => selected !== scope)
        : [...selectedScopes, scope];
      return { ...current, tradeScopes: tradeScopes.length ? tradeScopes : ["live"] };
    });
  };

  const toggleStrategy = (strategyId) => {
    setForm((current) => {
      const strategyIds = new Set(current.strategyIds.map(String));
      if (strategyIds.has(String(strategyId))) strategyIds.delete(String(strategyId));
      else strategyIds.add(String(strategyId));
      return { ...current, strategyIds: [...strategyIds] };
    });
  };

  const toggleWeekDay = (day) => {
    const days = form.config.daysOfWeek || [];
    if (days.includes(day) && days.length === 1) return;
    updateConfig("daysOfWeek", days.includes(day)
      ? days.filter((value) => value !== day)
      : [...days, day]);
  };

  const toggleConfigOption = (key, option) => {
    const selected = new Set(Array.isArray(form.config[key]) ? form.config[key] : []);
    if (selected.has(option)) selected.delete(option);
    else selected.add(option);
    updateConfig(key, [...selected]);
  };

  const toggleCustomOption = (option, multiple) => {
    if (!multiple) {
      updateConfig("value", form.config.value === option ? "" : option);
      return;
    }
    const selected = new Set(Array.isArray(form.config.value) ? form.config.value : []);
    if (selected.has(option)) selected.delete(option);
    else selected.add(option);
    updateConfig("value", [...selected]);
  };

  const renderTypeConfig = () => {
    if (form.ruleType === "allowed_time_window") {
      return (
        <div className={styles.typeFields}>
          <div className={styles.windowRows}>
            {(form.config.windows || []).map((window, index) => (
              <div className={styles.windowRow} key={index}>
                <label>Start time<input type="time" value={window.startTime || ""} onChange={(event) => updateTimeWindow(index, "startTime", event.target.value)} required /></label>
                <label>End time<input type="time" value={window.endTime || ""} onChange={(event) => updateTimeWindow(index, "endTime", event.target.value)} required /></label>
                {form.config.windows.length > 1 && <button className={styles.removeWindowButton} type="button" onClick={() => removeTimeWindow(index)} aria-label={`Remove time window ${index + 1}`}>Remove</button>}
              </div>
            ))}
          </div>
          <button className={styles.addWindowButton} type="button" onClick={addTimeWindow}>+ Add window</button>
          <label>Timezone<select value={form.config.timezone || browserTimezone} onChange={(event) => updateConfig("timezone", event.target.value)}>
            {[...new Set([form.config.timezone || browserTimezone, ...timezoneOptions])].map((timezone) => (
              <option key={timezone} value={timezone}>{timezone}{timezone === browserTimezone ? " (browser)" : ""}</option>
            ))}
          </select></label>
          <p className={styles.ruleHint}>Allowed time windows are checked against the trade entry time.</p>
          <div className={styles.dayPicker}>
            <span>Allowed days</span>
            <div className={styles.dayPills}>{weekDays.map(({ label, value }) => <button key={value} type="button" className={(form.config.daysOfWeek || []).includes(value) ? styles.dayActive : ""} aria-pressed={(form.config.daysOfWeek || []).includes(value)} onClick={() => toggleWeekDay(value)}>{label}</button>)}</div>
          </div>
        </div>
      );
    }
    if (form.ruleType === "max_consecutive_losses") {
      return (
        <div className={`${styles.row} ${styles.typeFields}`}>
          <label>Max consecutive losses<input type="number" min="1" step="1" placeholder="e.g., 2" value={form.config.maxLosses ?? ""} onChange={(event) => updateConfig("maxLosses", event.target.value)} required /></label>
          <label>Cooldown minutes (optional)<input type="number" min="0" step="1" placeholder="e.g., 30 (mins, optional)" value={form.config.cooldownMinutes ?? ""} onChange={(event) => updateConfig("cooldownMinutes", event.target.value)} /></label>
        </div>
      );
    }
    if (form.ruleType === "no_martingale_sizing") {
      return <p className={styles.ruleHint}>Keep risk size at or below the previous trade after a loss.</p>;
    }
    if (form.ruleType === "allowed_symbols") {
      return <label>Allowed symbols<input placeholder="e.g., EURUSD, GBPUSD" value={form.config.symbolsInput ?? (form.config.symbols || form.config.allowedSymbols || []).join(", ")} onChange={(event) => updateConfig("symbolsInput", event.target.value)} required /></label>;
    }
    if (form.ruleType === "allowed_directions" || form.ruleType === "allowed_sessions") {
      const directionRule = form.ruleType === "allowed_directions";
      const options = directionRule ? tradeDirectionOptions : tradeSessionOptions;
      const key = directionRule ? "directions" : "sessions";
      return (
        <div className={styles.choiceField}>
          <span>{directionRule ? "Allowed directions" : "Allowed sessions"}</span>
          <div className={styles.choicePills} role="group" aria-label={directionRule ? "Allowed directions" : "Allowed sessions"}>
            {options.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                className={`${styles.choicePill} ${(form.config[key] || []).includes(value) ? styles.choicePillActive : ""}`}
                aria-pressed={(form.config[key] || []).includes(value)}
                onClick={() => toggleConfigOption(key, value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      );
    }
    if (form.category === "custom_condition" || form.ruleType === "custom_condition") {
      const operator = form.config.operator || "<=";
      const field = form.config.field || "riskPercent";
      const fieldOptions = fixedCustomFieldOptions[field];
      const operators = customOperatorsForField(field);
      const inputConfig = customFieldInputConfig[field] || { type: "text", placeholder: "Enter a value" };
      const isMultiple = ["in", "not_in"].includes(operator);
      const selectedValues = Array.isArray(form.config.value) ? form.config.value : [];
      const valueText = Array.isArray(form.config.value) ? form.config.value.join(", ") : (form.config.value ?? "");
      return (
        <div className={`${styles.customCondition} ${styles.typeFields}`}>
          <label>Field<select value={field} onChange={(event) => changeConditionField(event.target.value)}>{customFields.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Operator<select value={operators.includes(operator) ? operator : defaultCustomOperator(field)} onChange={(event) => changeConditionOperator(event.target.value)}>{operators.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
          {fieldOptions ? (
            <div className={styles.choiceField}>
              <span>Value</span>
              <div className={styles.choicePills} role="group" aria-label={`${customFields.find(([value]) => value === field)?.[1] || field} value`}>
                {fieldOptions.map(({ value, label }) => {
                  const selected = isMultiple
                    ? selectedValues.includes(value)
                    : form.config.value === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      className={`${styles.choicePill} ${selected ? styles.choicePillActive : ""}`}
                      aria-pressed={selected}
                      onClick={() => toggleCustomOption(value, isMultiple)}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <label>Value<input
              type={inputConfig.type}
              min={inputConfig.min}
              max={inputConfig.max}
              step={inputConfig.step}
              placeholder={field === "symbol"
                ? inputConfig.placeholder
                : isMultiple ? "Separate values with commas" : inputConfig.placeholder}
              value={valueText}
              onChange={(event) => updateConfig("value", event.target.value)}
              required
            /></label>
          )}
        </div>
      );
    }
    if (configField) {
      return <label>{configField.label}<input type={configField.type} step={configField.step} min={configField.min} placeholder={configField.placeholder} value={configValue} onChange={(event) => updateConfig(configField.key, event.target.value)} required /></label>;
    }
    return null;
  };

  const formatMoney = (value) => {
    const amount = Number(value) || 0;
    return `${amount < 0 ? "-" : ""}$${Math.abs(amount).toFixed(2)}`;
  };

  const optimisticallyUpdateRule = (rule, deleted = false) => {
    const ruleId = String(rule._id);
    const nextEnabled = !rule.enabled;
    const removeFromVisibleRules = deleted || (filters.enabled && String(nextEnabled) !== filters.enabled);
    const wasVisible = rules.some((item) => String(item._id) === ruleId);
    if (removeFromVisibleRules) {
      setRules((current) => current.filter((item) => String(item._id) !== ruleId));
      if (wasVisible) {
        setRulePagination((current) => ({ ...current, total: Math.max(0, current.total - 1) }));
      }
    } else {
      setRules((current) => current.map((item) =>
        String(item._id) === ruleId ? { ...item, enabled: nextEnabled } : item));
    }

    const clearViolations = deleted || rule.enabled;
    if (clearViolations) {
      setSummary((current) => {
        if (!current) return current;
        const violations = (current.violations || []).filter((item) =>
          String(item.ruleId?._id || item.ruleId) !== ruleId);
        const byRule = (current.byRule || []).filter((item) => String(item.ruleId) !== ruleId);
        const topRules = (current.topRules || []).filter((item) => String(item.ruleId) !== ruleId);
        const noActiveRules = byRule.length === 0;
        return {
          ...current,
          violations,
          byRule,
          topRules,
          ...(noActiveRules ? {
            counts: { pass: 0, violation: 0, not_evaluable: 0 },
            passingChecks: 0,
            activeViolations: 0,
            notEvaluable: 0,
            complianceRate: null,
            violationPagination: { ...current.violationPagination, total: 0, page: 1, totalPages: 1 },
            impactComparison: {
              cleanTrades: { count: 0, netPnl: 0, winRate: 0, expectancyR: 0, avgGiveback: 0 },
              violatedTrades: { count: 0, netPnl: 0, winRate: 0, expectancyR: 0, avgGiveback: 0 },
            },
          } : {}),
        };
      });
    }
  };

  const toggleRule = async (rule) => {
    optimisticallyUpdateRule(rule);
    try {
      await request(`/compliance/rules/${rule._id}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: !rule.enabled }),
      });
      toastHelper.success(rule.enabled ? "Rule disabled" : "Rule enabled");
      setRulePage(1);
      setViolationPage(1);
      await load(true);
    }
    catch (error) {
      await load(true);
      setLimitReached(error.code === "ACTIVE_RULE_LIMIT_REACHED");
      toastHelper.error(error.message);
    }
  };

  const deleteRule = async (rule) => {
    optimisticallyUpdateRule(rule, true);
    try {
      await request(`/compliance/rules/${rule._id}`, { method: "DELETE" });
      toastHelper.success("Rule deleted");
      setRulePage(1);
      setViolationPage(1);
      await load(true);
    } catch (error) {
      await load(true);
      toastHelper.error(error.message);
    }
  };

  const viewTrade = async (tradeId) => {
    const linkedTradeId = typeof tradeId === "object" ? (tradeId?._id || tradeId?.id) : tradeId;
    if (!linkedTradeId) return toastHelper.error("This violation has no linked trade");
    setTradeLoading(true);
    try {
      const trade = await request(`/trades/${linkedTradeId}`);
      setSelectedTrade(trade);
    } catch (error) {
      toastHelper.error(error.message);
    } finally {
      setTradeLoading(false);
    }
  };

  if (!accountId) return <section className={`${styles.page} app-page`}><h1>Trading <span>Rules</span></h1><p>Create an account to configure compliance rules.</p></section>;

  return (
    <section className={`${styles.page} app-page`}>
      <header className="app-page-heading"><h1 className="app-page-title">Trading <span>Rules</span></h1><p>Track account-specific rules without blocking recorded trades.</p></header>
      <div className={styles.summary}>
        <div><strong>{summary?.counts?.pass || 0}</strong><span>Passing checks</span></div>
        <div><strong>{summary?.counts?.violation || 0}</strong><span>Active violations</span></div>
        <div><strong>{summary?.complianceRate == null ? "—" : `${summary.complianceRate}%`}</strong><span>Compliance rate</span></div>
        <div><strong>{summary?.counts?.not_evaluable || 0}</strong><span>Unchecked / Excluded</span></div>
      </div>
      <section className={styles.impactCard} aria-labelledby="discipline-impact-heading">
        <div className={styles.impactHeader}>
          <div>
            <h2 id="discipline-impact-heading">Discipline Impact</h2>
            <p className={styles.sectionSubtitle}>Clean vs. violated trades</p>
          </div>
        </div>
        <div className={styles.impactColumns}>
          {[
            ["Clean Trades (0 Violations)", summary?.impactComparison?.cleanTrades],
            ["Violated Trades (1+ Violations)", summary?.impactComparison?.violatedTrades],
          ].map(([label, impact]) => (
            <div className={styles.impactColumn} key={label}>
              <h3>{label}</h3>
              <div className={styles.impactMetrics}>
                <div><span>Trade count</span><strong>{impact?.count ?? 0}</strong></div>
                <div><span>Net P&amp;L</span><strong className={(impact?.netPnl || 0) >= 0 ? styles.profit : styles.loss}>{formatMoney(impact?.netPnl)}</strong></div>
                <div><span>Win rate</span><strong>{impact?.winRate ?? 0}%</strong></div>
                <div><span>Expectancy</span><strong>{impact?.expectancyR ?? 0}R</strong></div>
              </div>
            </div>
          ))}
        </div>
      </section>
      {error && <div className={styles.errorState} role="alert"><strong>Unable to load trading rules</strong><span>{error}</span><button type="button" onClick={() => load()}>Retry</button></div>}
      {limitReached && (
        <div className={styles.errorState} role="alert">
          <strong>Free plan active-rule limit reached</strong>
          <span>Disable an active rule or upgrade to Pro to create or enable another rule.</span>
          <button type="button" onClick={() => navigate("/app/upgrade")}>Upgrade to Pro</button>
        </div>
      )}
      <div className={styles.grid}>
        <div className={styles.leftColumn}>
        <div className={styles.card}>
          <div className={styles.listHeader}><div><h2>My Trading Rules</h2><p className={styles.sectionSubtitle}>Manage your account&apos;s trading conditions.</p></div>{rulePagination.total > 0 && <span>{rulePagination.total} matching rules</span>}</div>
          {(rulePagination.total > 0 || hasRuleFilters) && <div className={styles.filters}>
            <input aria-label="Search rules" placeholder="Search rules..." value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
            <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}><option value="">All categories</option><option value="risk_management">Risk</option><option value="strategy_execution">Strategy</option><option value="custom_condition">Custom condition</option></select>
            <select value={filters.enabled} onChange={(e) => setFilters({ ...filters, enabled: e.target.value })}><option value="">All statuses</option><option value="true">Enabled</option><option value="false">Disabled</option></select>
            <select value={filters.severity} onChange={(e) => setFilters({ ...filters, severity: e.target.value })}><option value="">All severity</option><option value="info">Info</option><option value="warning">Warning</option><option value="critical">Critical</option></select>
          </div>}
          {loading && rules.length === 0 ? <p>Loading rules...</p> : rules.length === 0 ? <p className={styles.empty}>{hasRuleFilters ? "No rules match the current filters." : "No trading rules yet. Create your first rule to get started."}</p> : <div className={styles.rulesScroll}><div className={styles.rules}>{rules.map((rule) => {
            const impact = ruleImpactById.get(String(rule._id));
            const violationCount = Math.max(
              ruleViolationCountById.get(String(rule._id)) || 0,
              impact?.violationCount || 0,
            );
            const strategyNames = (rule.strategyIds || [])
              .map((strategy) => typeof strategy === "object"
                ? strategy.name
                : strategies.find((item) => item._id === strategy)?.name)
              .filter(Boolean);
            const strategyLabel = strategyNames.join(", ") || rule.strategyId?.name || "All strategies";
            return <article className={styles.rule} key={rule._id}><div><strong>{rule.name}</strong><span>{typeLabels[rule.ruleType]} · {strategyLabel}</span>{rule.description && <p>{rule.description}</p>}<span className={styles.ruleImpact}>{violationCount} violations · {formatMoney(impact?.totalNetPnl)} net P&amp;L impact</span><span className={`${styles.badge} ${styles[rule.severity]}`}>{rule.severity}</span></div><div className={styles.ruleActions}><button type="button" onClick={() => edit(rule)}>Edit</button><button type="button" className={rule.enabled ? styles.disableButton : styles.enableButton} onClick={() => rule.enabled ? setRuleToDisable(rule) : toggleRule(rule)}>{rule.enabled ? "Disable" : "Enable"}</button><button type="button" className={styles.deleteButton} onClick={() => setRuleToDelete(rule)} aria-label={`Delete ${rule.name}`} title="Delete rule"><FaTrash aria-hidden="true" /></button></div></article>;
          })}</div></div>}
          {rulePagination.total > 0 && <div className={styles.pagination}><span>Showing {rules.length} of {rulePagination.total} rules</span>{rules.length < rulePagination.total && <button type="button" disabled={loading} onClick={() => setRulePage((page) => page + 1)}>{loading ? "Loading..." : "Show more"}</button>}</div>}
        </div>
        <div className={styles.card}>
          <div className={styles.listHeader}><div><h2>Violation History</h2><p className={styles.sectionSubtitle}>Recent recorded rule violations.</p></div>{(summary?.violationPagination?.total || 0) > 0 && <span>{summary.violationPagination.total} matching violations</span>}</div>
          {((summary?.violationPagination?.total || 0) > 0 || hasViolationFilters) && <div className={styles.filters}>
            <input aria-label="Search violations" placeholder="Search rule..." value={violationFilters.search} onChange={(e) => setViolationFilters({ ...violationFilters, search: e.target.value })} />
            <input type="date" aria-label="Violations from date" value={violationFilters.fromDate} onChange={(e) => setViolationFilters({ ...violationFilters, fromDate: e.target.value })} />
            <input type="date" aria-label="Violations to date" value={violationFilters.toDate} onChange={(e) => setViolationFilters({ ...violationFilters, toDate: e.target.value })} />
            <select value={violationFilters.severity} onChange={(e) => setViolationFilters({ ...violationFilters, severity: e.target.value })}><option value="">All severity</option><option value="info">Info</option><option value="warning">Warning</option><option value="critical">Critical</option></select>
          </div>}
          {loading && !summary ? <p>Loading violations...</p> : !summary?.violations?.length ? <p className={styles.empty}>{hasViolationFilters ? "No rule violations match the current filters." : "No rule violations recorded yet."}</p> : <div className={styles.rulesScroll}><div className={styles.rules}>{summary.violations.map((evaluation) => <article className={styles.rule} key={evaluation._id}><div><strong>{evaluation.ruleId?.name || "Trading rule"}</strong><span>Trade: {evaluation.entryTime ? new Date(evaluation.entryTime).toLocaleString() : "Entry time unavailable"} · {evaluation.message}</span><span>Evaluated: {new Date(evaluation.evaluatedAt).toLocaleString()}</span><p>Actual: {formatEvaluationValue(evaluation.actual)} · Expected: {formatEvaluationValue(evaluation.expected)}</p><button className={styles.viewTradeButton} type="button" onClick={() => viewTrade(evaluation.tradeId)} disabled={tradeLoading}>{tradeLoading ? "Loading trade..." : "View trade"}</button></div><span className={`${styles.badge} ${styles.critical}`}>{evaluation.ruleId?.severity || "Violation"}</span></article>)}</div></div>}
          {(summary?.violationPagination?.total || 0) > 0 && <div className={styles.pagination}><span>Showing {summary?.violations?.length || 0} of {summary.violationPagination.total} violations</span>{(summary?.violations?.length || 0) < (summary?.violationPagination?.total || 0) && <button type="button" disabled={loading} onClick={() => setViolationPage((page) => page + 1)}>{loading ? "Loading..." : "Show more"}</button>}</div>}
        </div>
        </div>
        <form className={`${styles.card} ${styles.createRuleCard}`} onSubmit={submit}>
          <h2>{editingId ? "Edit rule" : "Create Rule"}</h2>
          <label>Name<input placeholder="Enter a rule name" value={form.name} onChange={(e) => setForm((current) => ({ ...current, name: e.target.value }))} /></label>
          <label>Description (optional)<textarea placeholder="Add a brief description of this rule..." value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <label>Category<select value={form.category} onChange={(e) => { const category = e.target.value; const ruleType = category === "custom_condition" ? "custom_condition" : category === "risk_management" ? "max_risk_percent" : "allowed_directions"; changeRuleType(ruleType, category); }}><option value="risk_management">Risk management</option><option value="strategy_execution">Strategy execution</option><option value="custom_condition">Custom condition</option></select></label>
          {form.category !== "custom_condition" && <label>Rule type<select value={form.ruleType} onChange={(e) => changeRuleType(e.target.value)}>{categoryTypes.map((type) => <option key={type} value={type}>{typeLabels[type]}</option>)}</select></label>}
          {renderTypeConfig()}
          <div className={styles.advancedScope}>
            <button
              type="button"
              className={styles.advancedScopeToggle}
              aria-expanded={advancedScopeOpen}
              aria-controls="advanced-scope-fields"
              onClick={() => setAdvancedScopeOpen((open) => !open)}
            >
              <span className={styles.advancedScopeCopy}>
                <strong>Advanced scope</strong>
              </span>
              <span className={styles.advancedScopeChevron} aria-hidden="true" />
            </button>
            <div id="advanced-scope-fields" className={styles.advancedScopeFields} hidden={!advancedScopeOpen}>
              <div className={styles.scopePicker}>
                <span>Trade scope</span>
                <span className={styles.scopeHint}>Choose one or more trade types; selected scopes are highlighted.</span>
                <div className={styles.scopeChips} role="group" aria-label="Trade scope">
                  <button type="button" className={`${styles.scopeChip} ${form.tradeScopes.includes("all") || allTradeScopeValues.every((scope) => form.tradeScopes.includes(scope)) ? styles.scopeChipActive : ""}`} aria-pressed={form.tradeScopes.includes("all") || allTradeScopeValues.every((scope) => form.tradeScopes.includes(scope))} onClick={() => setForm((current) => ({ ...current, tradeScopes: current.tradeScopes.includes("all") || allTradeScopeValues.every((scope) => current.tradeScopes.includes(scope)) ? ["live"] : ["all"] }))}>All trades</button>
                  {tradeScopeOptions.map(([value, label]) => {
                    const selected = form.tradeScopes.includes("all") || form.tradeScopes.includes(value);
                    return <button key={value} type="button" className={`${styles.scopeChip} ${selected ? styles.scopeChipActive : ""}`} aria-pressed={selected} onClick={() => toggleTradeScope(value)}>{label}</button>;
                  })}
                </div>
              </div>
              <div className={styles.scopePicker}>
                <span>Strategy scope</span>
                {strategies.length > 6 && <input className={styles.strategySearch} type="search" aria-label="Search strategies" placeholder="Search strategies..." value={strategySearch} onChange={(event) => setStrategySearch(event.target.value)} />}
                <div className={styles.scopeChips} role="group" aria-label="Strategy scope">
                  <button type="button" className={`${styles.scopeChip} ${form.strategyIds.length === 0 ? styles.scopeChipActive : ""}`} aria-pressed={form.strategyIds.length === 0} onClick={() => setForm((current) => ({ ...current, strategyIds: [] }))}>All strategies</button>
                  {strategies.filter((strategy) => String(strategy.name || "").toLowerCase().includes(strategySearch.trim().toLowerCase())).map((strategy) => {
                    const selected = form.strategyIds.map(String).includes(String(strategy._id));
                    return <button key={strategy._id} type="button" className={`${styles.scopeChip} ${selected ? styles.scopeChipActive : ""}`} aria-pressed={selected} onClick={() => toggleStrategy(strategy._id)}>{strategy.name}</button>;
                  })}
                </div>
                {strategies.length > 0 && strategies.filter((strategy) => String(strategy.name || "").toLowerCase().includes(strategySearch.trim().toLowerCase())).length === 0 && <span className={styles.noStrategies}>No strategies match your search.</span>}
              </div>
            </div>
          </div>
          <label>Severity<select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}><option value="info">Info</option><option value="warning">Warning</option><option value="critical">Critical</option></select></label>
          {form.strategyIds.length > 0 && <label className={styles.check}><input type="checkbox" checked={form.override} onChange={(e) => setForm({ ...form, override: e.target.checked })} /> Override the account-level rule of the same type</label>}
          <div className={styles.actions}><button type="submit">{editingId ? "Save changes" : "Add rule"}</button>{editingId && <button type="button" className={styles.secondary} onClick={resetForm}>Cancel</button>}</div>
        </form>
      </div>
      <TradeHistoryTradeModal trade={selectedTrade} onClose={() => setSelectedTrade(null)} page={1} returnTo="/app/trading-rules" />
      <ConfirmationModal
        isOpen={Boolean(ruleToDelete)}
        title={`Delete "${ruleToDelete?.name || "trading rule"}"?`}
        message="This trading rule will be permanently deleted. This action cannot be undone."
        confirmText="Delete"
        cancelText="Cancel"
        onCancel={() => setRuleToDelete(null)}
        onConfirm={async () => {
          await deleteRule(ruleToDelete);
          setRuleToDelete(null);
        }}
      />
      <ConfirmationModal
        isOpen={Boolean(ruleToDisable)}
        title={`Disable "${ruleToDisable?.name || "trading rule"}"?`}
        message="This rule will stop being evaluated until it is enabled again."
        confirmText="Disable Rule"
        cancelText="Cancel"
        onCancel={() => setRuleToDisable(null)}
        onConfirm={async () => {
          await toggleRule(ruleToDisable);
          setRuleToDisable(null);
        }}
      />
    </section>
  );
};
