const assert = require("node:assert/strict");
const express = require("express");
const mongoose = require("mongoose");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const authMiddleware = require("../middleware/auth-middleware");
require("../models/tags-model");
require("../models/strategy-model");
const Trade = require("../models/trade-model");
const {
  closeTradeByID,
  getTradeByID,
} = require("../controllers/trade-controller");
const marketDataRoute = require("../routers/MarketData-router");
const { marketPriceService } = require("../services/market-price-service");

const mongoBaseUri = process.env.MONGO_EXCURSION_TEST_URI;

const runMongoExcursionIntegration = async () => {
  const databaseName = `kyros_excursion_flow_${process.pid}_${Date.now()}`;
  const secret = "market-data-mongodb-integration-secret";
  const originalSecret = process.env.JWT_SECRET_KEY;
  const originalGetPrices = marketPriceService.getPrices;
  const originalGetExcursionCandles = marketPriceService.getExcursionCandles;
  let server;
  process.env.JWT_SECRET_KEY = secret;

  try {
    const databaseUri = new URL(mongoBaseUri);
    databaseUri.pathname = `/${databaseName}`;
    await mongoose.connect(databaseUri.toString(), {
      serverSelectionTimeoutMS: 5000,
    });

    const userId = new mongoose.Types.ObjectId();
    const foreignUserId = new mongoose.Types.ObjectId();
    const accountId = new mongoose.Types.ObjectId();
    const instruments = [
      { marketType: "forex", symbol: "EURUSD" },
      { marketType: "crypto", symbol: "BTCUSDT" },
      { marketType: "stocks", symbol: "NVDA" },
      { marketType: "commodities", symbol: "XAUUSD" },
      { marketType: "indices", symbol: "US30" },
      { marketType: "futures", symbol: "NQ" },
    ];
    const entryTime = new Date(
      Math.floor(Date.now() / 60_000) * 60_000 - 10 * 60_000,
    );
    const tradeInputs = instruments.flatMap((instrument) =>
      ["long", "short"].map((direction) => ({
        userId,
        accountId,
        ...instrument,
        tradeDirection: direction,
        entryPrice: instrument.marketType === "forex" ? 1.1 : 100,
        stoplossPrice:
          instrument.marketType === "forex"
            ? direction === "long" ? 1.09 : 1.11
            : direction === "long" ? 99 : 101,
        initialStoplossPrice:
          instrument.marketType === "forex"
            ? direction === "long" ? 1.0 : 1.2
            : direction === "long" ? 90 : 110,
        initialRiskAmount: 25,
        positionSize: null,
        entryTime,
        dateTime: entryTime,
        exitTime: null,
        tradeStatus: "live",
      })),
    );
    tradeInputs.push({
      ...tradeInputs[0],
      userId: foreignUserId,
      symbol: "FOREIGN",
    });
    const [invalidRiskInput] = tradeInputs;
    tradeInputs.push({
      ...invalidRiskInput,
      symbol: "NVDA",
      marketType: "stocks",
      entryPrice: 100,
      stoplossPrice: 99,
      initialStoplossPrice: 100,
    });
    const savedTrades = await Trade.insertMany(tradeInputs);
    const ownedTrades = savedTrades.filter(
      (trade) => String(trade.userId) === String(userId),
    );
    const longCrypto = ownedTrades.find(
      (trade) =>
        trade.marketType === "crypto" && trade.tradeDirection === "long",
    );
    const invalidRiskTrade = ownedTrades[ownedTrades.length - 1];
    let priceStep = "high";
    const pricesByStep = {
      high: { forex: 1.102, default: 102 },
      low: { forex: 1.098, default: 98 },
      less: { forex: 1.101, default: 101 },
      postExit: { forex: 1.3, default: 200 },
    };

    marketPriceService.getPrices = async (requestedInstruments) =>
      requestedInstruments.map((instrument) => ({
        ...instrument,
        available: true,
        price:
          pricesByStep[priceStep][instrument.marketType] ??
          pricesByStep[priceStep].default,
        quoteToUsd: null,
        asOf: Date.now(),
        maxAgeSeconds: 120,
      }));
    marketPriceService.getExcursionCandles = async (
      instrument,
      startTime,
    ) => {
      const entry = instrument.marketType === "forex" ? 1.1 : 100;
      const step = instrument.marketType === "forex" ? 0.001 : 1;
      const precision = instrument.marketType === "forex" ? 3 : 0;
      const range =
        priceStep === "high"
          ? 3
          : priceStep === "low"
            ? 5
            : priceStep === "postExit"
              ? null
              : 1;
      return {
        available: true,
        intervalSeconds: 60,
        candles: [
          {
            time: startTime,
            low: range === null ? 1 : Number((entry - range * step).toFixed(precision)),
            high: range === null ? 200 : Number((entry + range * step).toFixed(precision)),
          },
        ],
      };
    };

    const app = express();
    app.use(express.json());
    app.use("/api/market-data", marketDataRoute);
    app.get("/api/trades/:id", authMiddleware, getTradeByID);
    app.patch("/api/trades/:id", authMiddleware, closeTradeByID);
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });

    const authorization = `Bearer ${jwt.sign({ userId: String(userId) }, secret)}`;
    const sendPriceRequest = () =>
      fetch(`http://127.0.0.1:${server.address().port}/api/market-data/prices`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: authorization,
        },
        body: JSON.stringify({
          instruments,
          trades: savedTrades.map((trade) => ({
            tradeId: String(trade._id),
          })),
        }),
      });

    const firstResponse = await sendPriceRequest();
    const firstBody = await firstResponse.json();
    assert.equal(firstResponse.status, 200);
    assert.equal(firstBody.prices.length, instruments.length);
    assert.equal(firstBody.excursions.length, ownedTrades.length);

    for (const trade of ownedTrades.filter((item) => item.symbol !== "FOREIGN")) {
      const saved = await Trade.findOne({ _id: trade._id, userId }).lean();
      const expectedHigh = trade.marketType === "forex" ? 1.103 : 103;
      const expectedLow = trade.marketType === "forex" ? 1.097 : 97;
      assert.equal(
        saved.excursions.maxFavorablePrice,
        trade.tradeDirection === "long" ? expectedHigh : expectedLow,
        `${trade.marketType}: ${JSON.stringify(saved.excursions)}`,
      );
      assert.equal(
        saved.excursions.maxAdversePrice,
        trade.tradeDirection === "short" ? expectedHigh : expectedLow,
        trade.marketType,
      );
      assert.equal(saved.excursions.asOf instanceof Date, true);
      assert.equal(saved.excursions.candleAsOf instanceof Date, true);
    }
    const savedInvalidRisk = await Trade.findById(invalidRiskTrade._id).lean();
    assert.equal(savedInvalidRisk.excursions.mfeR, null);

    priceStep = "low";
    const secondBody = await (await sendPriceRequest()).json();
    for (const trade of ownedTrades.filter((item) => item.symbol !== "FOREIGN")) {
      const stored = await Trade.findById(trade._id).lean();
      const excursion = secondBody.excursions.find(
        (item) => item.tradeId === String(trade._id),
      ).excursion;
      if (String(trade._id) === String(invalidRiskTrade._id)) {
        assert.equal(excursion.mfeR, null);
        assert.equal(excursion.maeR, null);
        continue;
      }
      const expectedHigh = trade.marketType === "forex" ? 1.105 : 105;
      const expectedLow = trade.marketType === "forex" ? 1.095 : 95;
      const expectedEntry = trade.marketType === "forex" ? 1.1 : 100;
      const initialRisk = trade.marketType === "forex" ? 0.1 : 10;
      if (trade.tradeDirection === "long") {
        assert.equal(stored.excursions.maxFavorablePrice, expectedHigh, trade.marketType);
        assert.equal(stored.excursions.maxAdversePrice, expectedLow, trade.marketType);
        assert.equal(
          excursion.maeR,
          Number((-(expectedEntry - expectedLow) / initialRisk).toFixed(4)),
          trade.marketType,
        );
      } else {
        assert.equal(stored.excursions.maxFavorablePrice, expectedLow, trade.marketType);
        assert.equal(stored.excursions.maxAdversePrice, expectedHigh, trade.marketType);
        assert.equal(
          excursion.mfeR,
          Number(((expectedEntry - expectedLow) / initialRisk).toFixed(4)),
          trade.marketType,
        );
      }
    }

    priceStep = "less";
    await sendPriceRequest();
    const monotonic = await Trade.findById(longCrypto._id).lean();
    assert.equal(monotonic.excursions.maxFavorablePrice, 105);
    assert.equal(monotonic.excursions.maxAdversePrice, 95);

    const detailResponse = await fetch(
      `http://127.0.0.1:${server.address().port}/api/trades/${longCrypto._id}`,
      { headers: { Authorization: authorization } },
    );
    const detailTrade = await detailResponse.json();
    assert.equal(detailResponse.status, 200, JSON.stringify(detailTrade));
    assert.equal(detailTrade.excursions.maxFavorablePrice, 105);
    assert.equal(detailTrade.excursions.maxAdversePrice, 95);

    const closeResponse = await fetch(
      `http://127.0.0.1:${server.address().port}/api/trades/${longCrypto._id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: authorization,
        },
        body: JSON.stringify({
          exitedPrice: [{ price: 105, volume: 100 }],
          pnl: 5,
          rr: 0.5,
          tradeResult: "win",
          exitTime: new Date().toISOString(),
        }),
      },
    );
    const closeBody = await closeResponse.json();
    assert.equal(closeResponse.status, 200, JSON.stringify(closeBody));
    assert.equal(closeBody.trade.excursions.maxFavorablePrice, 105);
    assert.equal(closeBody.trade.excursions.maxAdversePrice, 95);
    assert.equal(closeBody.trade.excursions.mfeR, 0.5);
    assert.equal(closeBody.trade.excursions.maeR, -0.5);

    priceStep = "postExit";
    const closedBody = await (await sendPriceRequest()).json();
    const frozen = closedBody.excursions.find(
      (item) => item.tradeId === String(longCrypto._id),
    ).excursion;
    assert.equal(frozen.maxFavorablePrice, 105);
    assert.equal(frozen.maxAdversePrice, 95);
    assert.equal(frozen.mfeR, 0.5);
    assert.equal(frozen.maeR, -0.5);
    const closedDetailResponse = await fetch(
      `http://127.0.0.1:${server.address().port}/api/trades/${longCrypto._id}`,
      { headers: { Authorization: authorization } },
    );
    const closedDetailTrade = await closedDetailResponse.json();
    assert.equal(closedDetailResponse.status, 200);
    assert.equal(closedDetailTrade.excursions.mfeR, 0.5);
    assert.equal(closedDetailTrade.excursions.maeR, -0.5);

    const foreignResponse = await fetch(
      `http://127.0.0.1:${server.address().port}/api/trades/${savedTrades.find(
        (trade) => String(trade.userId) === String(foreignUserId),
      )._id}`,
      { headers: { Authorization: authorization } },
    );
    assert.equal(foreignResponse.status, 404);
  } finally {
    marketPriceService.getPrices = originalGetPrices;
    marketPriceService.getExcursionCandles = originalGetExcursionCandles;
    if (server) {
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
    if (originalSecret === undefined) {
      delete process.env.JWT_SECRET_KEY;
    } else {
      process.env.JWT_SECRET_KEY = originalSecret;
    }
  }
};

test(
  "fresh quote excursions persist in MongoDB and return through trade details",
  { skip: !mongoBaseUri },
  runMongoExcursionIntegration,
);
