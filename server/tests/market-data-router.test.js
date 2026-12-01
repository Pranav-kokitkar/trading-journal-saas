const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const express = require("express");
const mongoose = require("mongoose");
const marketDataRoute = require("../routers/MarketData-router");
const Trade = require("../models/trade-model");
const { marketPriceService } = require("../services/market-price-service");
const jwt = require("jsonwebtoken");
const authMiddleware = require("../middleware/auth-middleware");
const { getTradeByID } = require("../controllers/trade-controller");

test("POST /api/market-data/prices is mounted and returns price results", async (t) => {
  const serverSource = fs.readFileSync(
    path.join(__dirname, "..", "server.js"),
    "utf8",
  );
  assert.match(
    serverSource,
    /app\.use\(["']\/api\/market-data["'],\s*marketDataRoute\)/,
  );

  const app = express();
  app.use(express.json());
  app.use("/api/market-data", marketDataRoute);

  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  const response = await fetch(
    `http://127.0.0.1:${server.address().port}/api/market-data/prices`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        instruments: [{ marketType: "futures", symbol: "ES=F" }],
      }),
    },
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.prices, [
    {
      marketType: "futures",
      symbol: "ES=F",
      available: false,
      reason: "unsupported",
    },
  ]);

  await t.test(
    "authenticated prices persist and return excursions for all supported markets",
    async (t) => {
      const originalGetPrices = marketPriceService.getPrices;
      const originalGetExcursionCandles = marketPriceService.getExcursionCandles;
      const originalFind = Trade.find;
      const originalFindOne = Trade.findOne;
      const originalFindOneAndUpdate = Trade.findOneAndUpdate;
      const originalJwtSecret = process.env.JWT_SECRET_KEY;
      const secret = "market-data-excursion-test-secret";
      process.env.JWT_SECRET_KEY = secret;

      const testObjectId = () => new mongoose.Types.ObjectId().toString();
      const userId = testObjectId();
      const accountId = testObjectId();
      const marketInstruments = [
        { marketType: "forex", symbol: "EURUSD" },
        { marketType: "crypto", symbol: "BTCUSDT" },
        { marketType: "stocks", symbol: "NVDA" },
        { marketType: "commodities", symbol: "XAUUSD" },
        { marketType: "indices", symbol: "US30" },
        { marketType: "futures", symbol: "NQ" },
      ];
      const quoteTime = Date.now();
      const trades = marketInstruments.flatMap((instrument, index) =>
        ["long", "short"].map((direction, directionIndex) => ({
          _id: testObjectId(),
          accountId,
          userId,
          tradeStatus: "live",
          deleted: false,
          ...instrument,
          tradeDirection: direction,
          entryPrice: 100,
          initialStoplossPrice: direction === "long" ? 90 : 110,
          initialRiskAmount: 25,
          positionSize: null,
          entryTime: new Date(quoteTime - 10 * 60_000),
          exitTime: null,
          excursions: null,
        })),
      );
      const invalidRiskTrade = {
        ...trades[0],
        _id: testObjectId(),
        marketType: "stocks",
        symbol: "NVDA",
        initialStoplossPrice: 100,
        excursions: null,
      };
      const otherUserTrade = {
        ...trades[0],
        _id: testObjectId(),
        userId: testObjectId(),
      };
      const storedTrades = [...trades, invalidRiskTrade, otherUserTrade];
      let price = 102;
      let priceServiceCalls = 0;

      const matches = (trade, query) => {
        if (String(trade.userId) !== String(query.userId)) return false;
        if (query._id?.$in && !query._id.$in.some((id) => String(id) === String(trade._id))) {
          return false;
        }
        if (query._id && !query._id.$in && String(query._id) !== String(trade._id)) {
          return false;
        }
        if (query.tradeStatus && trade.tradeStatus !== query.tradeStatus) return false;
        if (query.deleted?.$ne === true && trade.deleted === true) return false;
        if (query.accountId && String(trade.accountId) !== String(query.accountId)) return false;
        return true;
      };
      const queryForOne = (query) => ({
        populate() {
          return this;
        },
        lean: async () => storedTrades.find((trade) => matches(trade, query)) || null,
      });

      marketPriceService.getPrices = async (instruments) => {
        priceServiceCalls += 1;
        return instruments.map((instrument) => ({
          ...instrument,
          available: true,
          price,
          quoteToUsd: null,
          asOf: Date.now(),
          maxAgeSeconds: 120,
        }));
      };
      marketPriceService.getExcursionCandles = async (
        instrument,
        startTime,
      ) => ({
        available: true,
        intervalSeconds: 60,
        candles: [
          {
            time: startTime,
            low: price === 102 ? 97 : price === 98 ? 95 : 99,
            high: price === 102 ? 103 : price === 98 ? 105 : 101,
          },
        ],
      });
      Trade.find = (query) => ({
        select() {
          return this;
        },
        lean: async () => storedTrades.filter((trade) => matches(trade, query)),
      });
      Trade.findOne = queryForOne;
      Trade.findOneAndUpdate = (filter, update) => {
        const trade = storedTrades.find((candidate) => {
          if (!matches(candidate, filter)) return false;
          const currentAsOf = candidate.excursions?.asOf ?? null;
          const expectedAsOf = filter["excursions.asOf"] ?? null;
          return currentAsOf === null && expectedAsOf === null
            ? true
            : new Date(currentAsOf).getTime() === new Date(expectedAsOf).getTime();
        });
        if (trade) trade.excursions = update.$set.excursions;
        return {
          select() {
            return this;
          },
          lean: async () => (trade ? { _id: trade._id } : null),
        };
      };
      t.after(() => {
        marketPriceService.getPrices = originalGetPrices;
        marketPriceService.getExcursionCandles = originalGetExcursionCandles;
        Trade.find = originalFind;
        Trade.findOne = originalFindOne;
        Trade.findOneAndUpdate = originalFindOneAndUpdate;
        if (originalJwtSecret === undefined) {
          delete process.env.JWT_SECRET_KEY;
        } else {
          process.env.JWT_SECRET_KEY = originalJwtSecret;
        }
      });

      const app = express();
      app.use(express.json());
      app.use("/api/market-data", marketDataRoute);
      app.get("/api/trades/:id", authMiddleware, getTradeByID);
      const server = app.listen(0, "127.0.0.1");
      await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
      });
      t.after(
        () =>
          new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
          }),
      );

      const authorization = `Bearer ${jwt.sign({ userId }, secret)}`;
      const sendPriceRequest = () =>
        fetch(`http://127.0.0.1:${server.address().port}/api/market-data/prices`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: authorization,
          },
          body: JSON.stringify({
            instruments: marketInstruments,
            trades: [...trades, invalidRiskTrade, otherUserTrade].map(({ _id }) => ({
              tradeId: _id,
            })),
          }),
        });
      const readExcursion = (body, tradeId) =>
        body.excursions.find((item) => item.tradeId === tradeId)?.excursion;

      assert.equal(Trade.schema.path("excursions.maxFavorablePrice").instance, "Number");
      assert.equal(Trade.schema.path("excursions.mfeR").instance, "Number");
      assert.equal(Trade.schema.path("excursions.candleAsOf").instance, "Date");

      const firstResponse = await sendPriceRequest();
      const firstBody = await firstResponse.json();
      assert.equal(firstResponse.status, 200);
      assert.equal(firstBody.prices.length, marketInstruments.length);
      assert.equal(firstBody.excursions.length, trades.length + 1);
      for (let index = 0; index < trades.length; index += 2) {
        const longExcursion = readExcursion(firstBody, trades[index]._id);
        const shortExcursion = readExcursion(firstBody, trades[index + 1]._id);
        assert.equal(longExcursion.maxFavorablePrice, 103);
        assert.equal(longExcursion.maxAdversePrice, 97);
        assert.equal(longExcursion.maeR, -0.3);
        assert.equal(shortExcursion.maxFavorablePrice, 97);
        assert.equal(shortExcursion.maxAdversePrice, 103);
        assert.equal(shortExcursion.mfeR, 0.3);
      }
      assert.equal(readExcursion(firstBody, invalidRiskTrade._id).mfeR, null);

      price = 98;
      const secondBody = await (await sendPriceRequest()).json();
      for (let index = 0; index < trades.length; index += 2) {
        const longExcursion = readExcursion(secondBody, trades[index]._id);
        const shortExcursion = readExcursion(secondBody, trades[index + 1]._id);
        assert.equal(longExcursion.maxFavorablePrice, 105);
        assert.equal(longExcursion.maxAdversePrice, 95);
        assert.equal(longExcursion.maeR, -0.5);
        assert.equal(shortExcursion.maxFavorablePrice, 95);
        assert.equal(shortExcursion.maxAdversePrice, 105);
        assert.equal(shortExcursion.mfeR, 0.5);
      }

      price = 101;
      const lessFavorableBody = await (await sendPriceRequest()).json();
      assert.equal(
        readExcursion(lessFavorableBody, trades[0]._id).maxFavorablePrice,
        105,
      );
      assert.equal(
        readExcursion(lessFavorableBody, trades[1]._id).maxAdversePrice,
        105,
      );

      const detailResponse = await fetch(
        `http://127.0.0.1:${server.address().port}/api/trades/${trades[0]._id}`,
        { headers: { Authorization: authorization } },
      );
      const detailTrade = await detailResponse.json();
      assert.equal(detailResponse.status, 200);
      assert.equal(detailTrade.excursions.maxFavorablePrice, 105);
      assert.equal(detailTrade.excursions.maxAdversePrice, 95);

      trades[0].tradeStatus = "exited";
      trades[0].exitTime = new Date(Date.now());
      price = 200;
      const closedBody = await (await sendPriceRequest()).json();
      assert.equal(readExcursion(closedBody, trades[0]._id).maxFavorablePrice, 105);
      assert.equal(readExcursion(closedBody, trades[0]._id).maxAdversePrice, 95);
      assert.equal(priceServiceCalls, 4);

      const foreignTradeResponse = await fetch(
        `http://127.0.0.1:${server.address().port}/api/trades/${otherUserTrade._id}`,
        { headers: { Authorization: authorization } },
      );
      assert.equal(foreignTradeResponse.status, 404);
    },
  );
  t.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );

});
