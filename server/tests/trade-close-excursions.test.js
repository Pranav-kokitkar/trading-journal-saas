const assert = require("node:assert/strict");
const test = require("node:test");
const Account = require("../models/account-model");
const Trade = require("../models/trade-model");
const auditService = require("../services/audit-service");
const complianceService = require("../services/compliance-service");
const { closeTradeByID } = require("../controllers/trade-controller");

test("closing a trade preserves its persisted excursion values", async (t) => {
  const tradeId = "64b000000000000000000001";
  const userId = "64b000000000000000000002";
  const excursions = {
    maxFavorablePrice: 125,
    maxAdversePrice: 95,
    mfePoints: 25,
    maePoints: 5,
    mfeR: 2.5,
    maeR: -0.5,
    asOf: new Date("2026-11-29T10:04:00.000Z"),
  };
  let storedTrade = {
    _id: tradeId,
    userId,
    accountId: "64b000000000000000000003",
    tradeStatus: "live",
    tradeDirection: "long",
    entryPrice: 100,
    stoplossPrice: 95,
    initialStoplossPrice: 90,
    entryTime: new Date("2026-11-29T10:00:00.000Z"),
    dateTime: new Date("2026-11-29T10:00:00.000Z"),
    exitedPrice: [],
    excursions,
  };

  t.mock.method(Trade, "findById", () => ({
    lean: async () => ({ ...storedTrade }),
  }));
  t.mock.method(Trade, "findOneAndUpdate", (filter, update) => {
    assert.equal(filter._id, tradeId);
    assert.equal(Object.hasOwn(update, "excursions"), false);
    storedTrade = { ...storedTrade, ...update };
    return {
      populate() {
        return this;
      },
      lean: async () => ({ ...storedTrade }),
    };
  });
  t.mock.method(auditService, "log", async () => {});
  t.mock.method(console, "error", () => {});
  t.mock.method(Account, "findOne", () => ({
    select() {
      return this;
    },
    lean: async () => {
      throw new Error("No database required for controller unit test");
    },
  }));
  t.mock.method(complianceService, "reevaluateAffectedDay", async () => {});
  t.mock.method(complianceService, "evaluateTradeCompliance", async () => {});

  let responseStatus;
  let responseBody;
  const response = {
    status(status) {
      responseStatus = status;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  await closeTradeByID(
    {
      user: { id: userId },
      params: { id: tradeId },
      body: {
        exitedPrice: [{ price: 110, volume: 100 }],
        pnl: 10,
        rr: 1,
        tradeResult: "win",
        exitTime: new Date("2026-11-29T10:05:00.000Z"),
      },
    },
    response,
  );

  assert.equal(responseStatus, 200);
  assert.equal(responseBody.trade.tradeStatus, "exited");
  assert.equal(responseBody.trade.stoplossPrice, 95);
  assert.deepEqual(responseBody.trade.excursions, excursions);
  assert.equal(storedTrade.stoplossPrice, 95);
  assert.deepEqual(storedTrade.excursions, excursions);
});
