const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const TradingRule = require("../models/trading-rule-model");
const RuleEvaluation = require("../models/rule-evaluation-model");
const Trade = require("../models/trade-model");
const Account = require("../models/account-model");
const {
  createRule,
  deleteRule,
  getSummary,
  getTradeCompliance,
  updateRule,
} = require("../controllers/compliance-controller");
const { evaluateTradeCompliance, evaluateTradeRules } = require("../services/compliance-service");

const mongoUri = process.env.COMPLIANCE_TEST_MONGO_URI || process.env.MONGODB_URI || process.env.MONGO_URI;
const canRun = Boolean(mongoUri);
const userId = new mongoose.Types.ObjectId();
const accountId = new mongoose.Types.ObjectId();
const otherAccountId = new mongoose.Types.ObjectId();

test("supported rule types are accepted only for their categories", () => {
  const supportedByCategory = {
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
  for (const [category, ruleTypes] of Object.entries(supportedByCategory)) {
    for (const ruleType of ruleTypes) {
      assert.equal(TradingRule.validateCategory(category, ruleType), null, `${category}: ${ruleType}`);
    }
  }
  assert.equal(TradingRule.validateCategory("risk_management", "allowed_symbols"), "Unsupported rule type for category");
  assert.equal(TradingRule.validateCategory("strategy_execution", "max_risk_percent"), "Unsupported rule type for category");
});

test("deleting a rule cleans up evaluations and resets summary violations", { skip: !canRun }, async (t) => {
  await mongoose.connect(mongoUri);
  const testUserId = new mongoose.Types.ObjectId();
  const testAccountId = new mongoose.Types.ObjectId();
  const orphanRuleId = new mongoose.Types.ObjectId();
  t.after(async () => {
    await Promise.all([
      TradingRule.deleteMany({ userId: testUserId }),
      Trade.deleteMany({ userId: testUserId }),
      RuleEvaluation.deleteMany({ userId: testUserId }),
      Account.deleteMany({ userId: testUserId }),
    ]);
    await mongoose.disconnect();
  });

  await Account.create({
    _id: testAccountId,
    userId: testUserId,
    name: "Rule deletion test account",
    initialCapital: 1000,
  });
  const rule = await TradingRule.create({
    userId: testUserId,
    accountId: testAccountId,
    name: "Rule to delete",
    category: "risk_management",
    ruleType: "max_risk_percent",
    config: { maxPercent: 1 },
  });
  const trade = await Trade.create({
    userId: testUserId,
    accountId: testAccountId,
    marketType: "crypto",
    symbol: "TEST",
    tradeDirection: "long",
    entryPrice: 100,
    stoplossPrice: 99,
    riskPercent: 2,
    riskAmount: 20,
    dateTime: new Date(),
    entryTime: new Date(),
    tradeStatus: "live",
  });
  const evaluations = await evaluateTradeCompliance({ userId: testUserId, tradeId: trade._id });
  assert.equal(evaluations[0].status, "violation");
  await RuleEvaluation.create({
    userId: testUserId,
    accountId: testAccountId,
    tradeId: trade._id,
    ruleId: orphanRuleId,
    revision: "legacy-orphan",
    status: "violation",
    ruleSnapshot: {},
    message: "Legacy orphaned evaluation",
  });

  const createResponse = () => ({
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  });
  const before = createResponse();
  await getSummary(
    { userID: testUserId.toString(), query: { accountId: testAccountId.toString() } },
    before,
  );
  assert.equal(before.body.activeViolations, 1);
  assert.equal(before.body.violations.length, 1);

  const deleted = createResponse();
  await deleteRule(
    { userID: testUserId.toString(), params: { id: rule._id.toString() } },
    deleted,
  );
  assert.equal(deleted.statusCode, 200);
  assert.equal(await RuleEvaluation.countDocuments({ ruleId: { $in: [rule._id, orphanRuleId] } }), 0);

  const after = createResponse();
  await getSummary(
    { userID: testUserId.toString(), query: { accountId: testAccountId.toString() } },
    after,
  );
  assert.equal(after.body.activeViolations, 0);
  assert.equal(after.body.counts.violation, 0);
  assert.deepEqual(after.body.violations, []);
});

test("compliance summary orders violations by trade entry time before evaluation time", { skip: !canRun }, async (t) => {
  await mongoose.connect(mongoUri);
  const testUserId = new mongoose.Types.ObjectId();
  const testAccountId = new mongoose.Types.ObjectId();
  const rule = await TradingRule.create({
    userId: testUserId,
    accountId: testAccountId,
    name: "Newest violations first",
    category: "risk_management",
    ruleType: "max_risk_percent",
    config: { maxPercent: 1 },
  });
  await Account.create({
    _id: testAccountId,
    userId: testUserId,
    name: "Violation sort test account",
    initialCapital: 1000,
  });
  t.after(async () => {
    await Promise.all([
      TradingRule.deleteMany({ _id: rule._id }),
      Trade.deleteMany({ userId: testUserId }),
      RuleEvaluation.deleteMany({ userId: testUserId }),
      Account.deleteMany({ userId: testUserId }),
    ]);
    await mongoose.disconnect();
  });

  const [olderTrade, newerTrade] = await Trade.create([
    {
      userId: testUserId,
      accountId: testAccountId,
      marketType: "crypto",
      symbol: "OLDER",
      tradeDirection: "long",
      entryPrice: 100,
      stoplossPrice: 99,
      riskPercent: 2,
      riskAmount: 20,
      tradeStatus: "live",
      dateTime: new Date("2024-01-02T10:00:00Z"),
      entryTime: new Date("2024-01-02T10:00:00Z"),
    },
    {
      userId: testUserId,
      accountId: testAccountId,
      marketType: "crypto",
      symbol: "NEWER",
      tradeDirection: "long",
      entryPrice: 100,
      stoplossPrice: 99,
      riskPercent: 2,
      riskAmount: 20,
      tradeStatus: "live",
      dateTime: new Date("2024-01-03T10:00:00Z"),
      entryTime: new Date("2024-01-03T10:00:00Z"),
    },
  ]);
  await Promise.all([olderTrade, newerTrade].map((trade) =>
    evaluateTradeCompliance({ userId: testUserId, tradeId: trade._id })));
  await Promise.all([
    RuleEvaluation.updateOne(
      { tradeId: olderTrade._id, ruleId: rule._id },
      { $set: { evaluatedAt: new Date("2024-01-04T10:00:00Z") } },
    ),
    RuleEvaluation.updateOne(
      { tradeId: newerTrade._id, ruleId: rule._id },
      { $set: { evaluatedAt: new Date("2024-01-02T10:00:00Z") } },
    ),
  ]);

  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await getSummary({
    userID: testUserId.toString(),
    query: { accountId: testAccountId.toString() },
  }, response);
  assert.deepEqual(
    response.body.violations.map((violation) => violation.tradeId),
    [String(newerTrade._id), String(olderTrade._id)],
  );
  assert.deepEqual(
    response.body.violations.map((violation) => new Date(violation.entryTime).toISOString()),
    ["2024-01-03T10:00:00.000Z", "2024-01-02T10:00:00.000Z"],
  );
});

test("maximum risk evaluation persists violations, passes, missing data, isolation, and idempotency", { skip: !canRun }, async (t) => {
  await mongoose.connect(mongoUri);
  const rule = await TradingRule.create({
    userId,
    accountId,
    name: "Integration max risk",
    category: "risk_management",
    ruleType: "max_risk_percent",
    config: { maxPercent: 1 },
    enabled: true,
  });
  await Account.create([
    { _id: accountId, userId, name: "Compliance test account", initialCapital: 1000 },
    { _id: otherAccountId, userId, name: "Other compliance account", initialCapital: 1000 },
  ]);

  t.after(async () => {
    await Promise.all([
      TradingRule.deleteMany({ _id: rule._id }),
      Trade.deleteMany({ userId }),
      RuleEvaluation.deleteMany({ userId }),
      Account.deleteMany({ userId }),
    ]);
    await mongoose.disconnect();
  });

  const createTrade = (riskPercent, riskAmount, tradeAccountId = accountId) => Trade.create({
    userId,
    accountId: tradeAccountId,
    marketType: "crypto",
    symbol: "TEST",
    tradeDirection: "long",
    entryPrice: 100,
    stoplossPrice: 99,
    riskPercent,
    riskAmount,
    dateTime: new Date(),
    entryTime: new Date(),
    tradeStatus: "live",
  });

  const violationTrade = await createTrade(2, 20);
  const violation = await evaluateTradeCompliance({ userId, tradeId: violationTrade._id });
  assert.equal(violation.find((item) => String(item.ruleId) === String(rule._id)).status, "violation");

  const passTrade = await createTrade(0.5, 5);
  const pass = await evaluateTradeCompliance({ userId, tradeId: passTrade._id });
  assert.equal(pass.find((item) => String(item.ruleId) === String(rule._id)).status, "pass");

  const boundaryTrade = await createTrade(1, 10);
  const boundary = await evaluateTradeCompliance({ userId, tradeId: boundaryTrade._id });
  assert.equal(boundary.find((item) => String(item.ruleId) === String(rule._id)).status, "pass");

  const missingTrade = await createTrade(null, 0);
  const missing = await evaluateTradeCompliance({ userId, tradeId: missingTrade._id });
  assert.equal(missing.find((item) => String(item.ruleId) === String(rule._id)).status, "not_evaluable");

  const isolatedTrade = await createTrade(2, 20, otherAccountId);
  assert.equal((await evaluateTradeCompliance({ userId, tradeId: isolatedTrade._id }).catch(() => [])).length, 0);

  await evaluateTradeCompliance({ userId, tradeId: violationTrade._id });
  assert.equal(
    await RuleEvaluation.countDocuments({ ruleId: rule._id, tradeId: violationTrade._id }),
    1,
  );

  const response = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  await getTradeCompliance(
    { userID: userId.toString(), params: { tradeId: violationTrade._id.toString() } },
    response,
  );
  assert.equal(response.body[0].status, "violation");

  const summaryResponse = { ...response, body: null };
  await getSummary(
    { userID: userId.toString(), query: { accountId: accountId.toString() } },
    summaryResponse,
  );
  assert.equal(summaryResponse.body.counts.violation, 1);
});

test("all other implemented rule types produce violations when their conditions fail", { skip: !canRun }, async (t) => {
  await mongoose.connect(mongoUri);
  const testUserId = new mongoose.Types.ObjectId();
  const testAccountId = new mongoose.Types.ObjectId();
  const ruleInputs = [
    ["max_daily_loss", { maxLoss: 10 }],
    ["max_trades_per_day", { maxTrades: 0 }],
    ["required_stop_loss", {}],
    ["min_rr", { minRatio: 2 }],
    ["allowed_directions", { directions: ["short"] }],
    ["allowed_sessions", { sessions: ["london"] }],
  ];
  const rules = await TradingRule.insertMany(ruleInputs.map(([ruleType, config]) => ({
    userId: testUserId,
    accountId: testAccountId,
    name: `Integration ${ruleType}`,
    category: ruleType.startsWith("allowed_") ? "strategy_execution" : "risk_management",
    ruleType,
    config,
  })));
  await Account.create({
    _id: testAccountId,
    userId: testUserId,
    name: "Rule type test account",
    initialCapital: 1000,
  });
  const trade = await Trade.create({
    userId: testUserId,
    accountId: testAccountId,
    marketType: "crypto",
    symbol: "TEST",
    tradeDirection: "long",
    entryPrice: 100,
    stoplossPrice: 0,
    riskPercent: 1,
    riskAmount: 10,
    pnl: -11,
    rr: 1,
    session: "new york",
    dateTime: new Date(),
    entryTime: new Date(),
    tradeStatus: "live",
  });

  t.after(async () => {
    await Promise.all([
      TradingRule.deleteMany({ userId: testUserId }),
      Trade.deleteMany({ userId: testUserId }),
      RuleEvaluation.deleteMany({ userId: testUserId }),
      Account.deleteMany({ userId: testUserId }),
    ]);
    await mongoose.disconnect();
  });

  const evaluations = await evaluateTradeCompliance({ userId: testUserId, tradeId: trade._id });
  for (const rule of rules) {
    const evaluation = evaluations.find((item) => String(item.ruleId) === String(rule._id));
    assert.equal(evaluation.status, "violation", rule.ruleType);
  }
});

test("multiple allowed time windows pass any matching entry time and report readable times", { skip: !canRun }, async (t) => {
  await mongoose.connect(mongoUri);
  const testUserId = new mongoose.Types.ObjectId();
  const testAccountId = new mongoose.Types.ObjectId();
  const rule = await TradingRule.create({
    userId: testUserId,
    accountId: testAccountId,
    name: "Two daily trading sessions",
    category: "strategy_execution",
    ruleType: "allowed_time_window",
    config: {
      windows: [
        { startTime: "13:30", endTime: "14:30" },
        { startTime: "19:30", endTime: "20:30" },
      ],
      timezone: "Asia/Calcutta",
      daysOfWeek: [2],
    },
  });
  await Account.create({
    _id: testAccountId,
    userId: testUserId,
    name: "Multi-window test account",
    initialCapital: 1000,
  });
  t.after(async () => {
    await Promise.all([
      TradingRule.deleteMany({ _id: rule._id }),
      Trade.deleteMany({ userId: testUserId }),
      RuleEvaluation.deleteMany({ userId: testUserId }),
      Account.deleteMany({ userId: testUserId }),
    ]);
    await mongoose.disconnect();
  });

  const createTrade = (entryTime) => Trade.create({
    userId: testUserId,
    accountId: testAccountId,
    marketType: "crypto",
    symbol: "TEST",
    tradeDirection: "long",
    entryPrice: 100,
    stoplossPrice: 99,
    riskPercent: 1,
    riskAmount: 10,
    tradeStatus: "live",
    dateTime: entryTime,
    entryTime,
  });
  const eveningTrade = await createTrade(new Date("2024-01-02T14:40:00Z"));
  const outsideTrade = await createTrade(new Date("2024-01-02T10:30:00Z"));
  const [eveningEvaluation] = await evaluateTradeCompliance({
    userId: testUserId,
    tradeId: eveningTrade._id,
  });
  const [outsideEvaluation] = await evaluateTradeCompliance({
    userId: testUserId,
    tradeId: outsideTrade._id,
  });

  assert.equal(eveningEvaluation.status, "pass");
  assert.equal(outsideEvaluation.status, "violation");
  assert.equal(outsideEvaluation.actual, "Tue 16:00 (Asia/Calcutta)");
  assert.equal(
    outsideEvaluation.expected,
    "13:30–14:30, 19:30–20:30 (Asia/Calcutta)",
  );
});

test("multi-window rules normalize 12-hour and unpadded times on create and update", { skip: !canRun }, async (t) => {
  await mongoose.connect(mongoUri);
  const testUserId = new mongoose.Types.ObjectId();
  const testAccountId = new mongoose.Types.ObjectId();
  await Account.create({
    _id: testAccountId,
    userId: testUserId,
    name: "Time normalization test account",
    initialCapital: 1000,
  });
  t.after(async () => {
    await Promise.all([
      TradingRule.deleteMany({ userId: testUserId }),
      RuleEvaluation.deleteMany({ userId: testUserId }),
      Account.deleteMany({ userId: testUserId }),
    ]);
    await mongoose.disconnect();
  });

  const createResponse = () => ({
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  });
  const created = createResponse();
  await createRule({
    userID: testUserId.toString(),
    body: {
      accountId: testAccountId.toString(),
      name: "Normalized sessions",
      category: "strategy_execution",
      ruleType: "allowed_time_window",
      config: {
        windows: [
          { startTime: "1:30 PM", endTime: "2:30 pm" },
          { startTime: "7:30", endTime: "8:30 PM" },
        ],
        timezone: "UTC",
        daysOfWeek: [],
      },
    },
  }, created);
  assert.equal(created.statusCode, 201);
  assert.deepEqual(created.body.config.windows, [
    { startTime: "13:30", endTime: "14:30" },
    { startTime: "07:30", endTime: "20:30" },
  ]);
  assert.deepEqual(created.body.config.daysOfWeek, [0, 1, 2, 3, 4, 5, 6]);

  const updated = createResponse();
  await updateRule({
    userID: testUserId.toString(),
    params: { id: created.body._id.toString() },
    body: {
      config: {
        windows: [
          { startTime: "9:05", endTime: "10:05 PM" },
          { startTime: "12:00 AM", endTime: "12:45 AM" },
        ],
        timezone: "UTC",
        daysOfWeek: [],
      },
    },
  }, updated);
  assert.equal(updated.statusCode, 200);
  assert.deepEqual(updated.body.config.windows, [
    { startTime: "09:05", endTime: "22:05" },
    { startTime: "00:00", endTime: "00:45" },
  ]);
  assert.deepEqual(updated.body.config.daysOfWeek, [0, 1, 2, 3, 4, 5, 6]);
});

test("time windows, consecutive losses, custom conditions, missing entry time, and P&L impact are evaluated", { skip: !canRun }, async (t) => {
  await mongoose.connect(mongoUri);
  const testUserId = new mongoose.Types.ObjectId();
  const testAccountId = new mongoose.Types.ObjectId();
  const performanceAccountId = new mongoose.Types.ObjectId();
  const rules = await TradingRule.insertMany([
    {
      userId: testUserId,
      accountId: testAccountId,
      name: "Allowed trading hours",
      category: "strategy_execution",
      ruleType: "allowed_time_window",
      config: { startTime: "09:00", endTime: "11:00", timezone: "UTC", daysOfWeek: [2] },
    },
    {
      userId: testUserId,
      accountId: testAccountId,
      name: "Loss cooldown",
      category: "risk_management",
      ruleType: "max_consecutive_losses",
      config: { maxLosses: 1 },
    },
    {
      userId: testUserId,
      accountId: testAccountId,
      name: "Custom risk condition",
      category: "risk_management",
      ruleType: "custom_condition",
      config: { field: "riskPercent", operator: ">=", value: 1 },
    },
    {
      userId: testUserId,
      accountId: testAccountId,
      name: "Manual risk check",
      category: "risk_management",
      ruleType: "max_risk_amount",
      config: { maxAmount: 5 },
      evaluationMode: "manual",
    },
    {
      userId: testUserId,
      accountId: performanceAccountId,
      name: "Performance max risk",
      category: "risk_management",
      ruleType: "max_risk_percent",
      config: { maxPercent: 1 },
    },
  ]);
  await Account.create([
    { _id: testAccountId, userId: testUserId, name: "Rule logic account", initialCapital: 1000 },
    { _id: performanceAccountId, userId: testUserId, name: "P&L account", initialCapital: 1000 },
  ]);

  t.after(async () => {
    await Promise.all([
      TradingRule.deleteMany({ userId: testUserId }),
      Trade.deleteMany({ userId: testUserId }),
      RuleEvaluation.deleteMany({ userId: testUserId }),
      Account.deleteMany({ userId: testUserId }),
    ]);
    await mongoose.disconnect();
  });

  const losingTrade = await Trade.create({
    userId: testUserId,
    accountId: testAccountId,
    marketType: "crypto",
    symbol: "TEST",
    tradeDirection: "long",
    entryPrice: 100,
    stoplossPrice: 99,
    riskPercent: 0.5,
    riskAmount: 5,
    pnl: -10,
    tradeResult: "loss",
    tradeStatus: "exited",
    dateTime: new Date("2024-01-02T08:00:00Z"),
    entryTime: new Date("2024-01-02T08:00:00Z"),
    exitTime: new Date("2024-01-02T09:00:00Z"),
  });
  const entryTrade = await Trade.create({
    userId: testUserId,
    accountId: testAccountId,
    marketType: "crypto",
    symbol: "TEST",
    tradeDirection: "long",
    entryPrice: 100,
    stoplossPrice: 99,
    riskPercent: 2,
    riskAmount: 10,
    tradeStatus: "live",
    ruleSelfChecks: { [String(rules[3]._id)]: "violated" },
    dateTime: new Date("2024-01-02T10:00:00Z"),
    entryTime: new Date("2024-01-02T10:00:00Z"),
  });
  const entryEvaluations = await evaluateTradeRules(entryTrade, testUserId, testAccountId);
  assert.equal(rules[3].evaluationMode, "auto");
  const byType = new Map(rules.map((rule) => [
    rule.ruleType,
    entryEvaluations.find((evaluation) => String(evaluation.ruleId) === String(rule._id)),
  ]));
  assert.equal(byType.get("allowed_time_window").status, "pass");
  assert.equal(byType.get("max_consecutive_losses").status, "violation");
  assert.equal(byType.get("custom_condition").status, "pass");
  assert.equal(byType.get("custom_condition").expected, "operator: >=; value: 1");
  assert.equal(byType.get("max_risk_amount").status, "violation");
  assert.equal(byType.get("max_risk_amount").manualStatus, undefined);

  const failingCustomRule = await TradingRule.create({
    userId: testUserId,
    accountId: testAccountId,
    name: "Failing custom risk condition",
    category: "risk_management",
    ruleType: "custom_condition",
    config: { field: "riskPercent", operator: ">", value: 3 },
  });
  const failedCustomEvaluation = (await evaluateTradeRules(entryTrade, testUserId, testAccountId))
    .find((evaluation) => String(evaluation.ruleId) === String(failingCustomRule._id));
  assert.equal(failedCustomEvaluation.status, "violation");
  assert.equal(failedCustomEvaluation.expected, "operator: >; value: 3");

  const backtestTrade = await Trade.create({
    userId: testUserId,
    accountId: testAccountId,
    marketType: "crypto",
    symbol: "TEST",
    tradeDirection: "long",
    entryPrice: 100,
    stoplossPrice: 99,
    riskPercent: 2,
    riskAmount: 10,
    tradeMode: "backtest",
    tradeStatus: "live",
    dateTime: new Date("2024-01-02T10:30:00Z"),
    entryTime: new Date("2024-01-02T10:30:00Z"),
  });
  assert.deepEqual(await evaluateTradeRules(backtestTrade, testUserId, testAccountId), []);

  const missingEntryId = new mongoose.Types.ObjectId();
  await Trade.collection.insertOne({
    _id: missingEntryId,
    userId: testUserId,
    accountId: testAccountId,
    marketType: "crypto",
    symbol: "TEST",
    tradeDirection: "long",
    entryPrice: 100,
    stoplossPrice: 99,
    riskPercent: 1,
    riskAmount: 10,
    dateTime: new Date("2024-01-02T10:00:00Z"),
    tradeStatus: "live",
  });
  const missingTimeEvaluations = await evaluateTradeCompliance({ userId: testUserId, tradeId: missingEntryId });
  assert.equal(
    missingTimeEvaluations.find((evaluation) => String(evaluation.ruleId) === String(rules[0]._id)).status,
    "not_evaluable",
  );

  const performanceTrades = await Trade.create([
    {
      userId: testUserId,
      accountId: performanceAccountId,
      marketType: "crypto",
      symbol: "RISKY",
      tradeDirection: "long",
      entryPrice: 100,
      stoplossPrice: 99,
      riskPercent: 2,
      riskAmount: 10,
      pnl: 20,
      tradeStatus: "exited",
      dateTime: new Date("2024-01-02T10:00:00Z"),
      entryTime: new Date("2024-01-02T10:00:00Z"),
      exitTime: new Date("2024-01-02T11:00:00Z"),
      excursions: { mfePnl: 25 },
    },
    {
      userId: testUserId,
      accountId: performanceAccountId,
      marketType: "crypto",
      symbol: "CLEAN",
      tradeDirection: "long",
      entryPrice: 100,
      stoplossPrice: 99,
      riskPercent: 0.5,
      riskAmount: 10,
      pnl: -5,
      tradeStatus: "exited",
      dateTime: new Date("2024-01-02T12:00:00Z"),
      entryTime: new Date("2024-01-02T12:00:00Z"),
      exitTime: new Date("2024-01-02T13:00:00Z"),
    },
  ]);
  await Promise.all(performanceTrades.map((trade) =>
    evaluateTradeRules(trade, testUserId, performanceAccountId)));

  const summaryResponse = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await getSummary({
    userID: testUserId.toString(),
    query: {
      accountId: performanceAccountId.toString(),
      startDate: "2024-01-02",
      endDate: "2024-01-02",
      includeImported: "false",
    },
  }, summaryResponse);
  assert.equal(summaryResponse.body.impactComparison.violatedTrades.count, 1);
  assert.equal(summaryResponse.body.impactComparison.violatedTrades.netPnl, 20);
  assert.equal(summaryResponse.body.impactComparison.cleanTrades.count, 1);
  assert.equal(summaryResponse.body.impactComparison.cleanTrades.netPnl, -5);
  assert.equal(summaryResponse.body.byRule[0].violationCount, 1);
  assert.equal(summaryResponse.body.byRule[0].totalNetPnl, 20);
});
