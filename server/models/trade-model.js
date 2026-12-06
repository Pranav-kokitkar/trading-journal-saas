const mongoose = require("mongoose");

const exitedPriceSchema = new mongoose.Schema({
  price: { type: Number, required: true },
  volume: { type: Number, required: true },
});

const exitTimestampSchema = new mongoose.Schema({
  price: { type: Number, required: true },
  volume: { type: Number, required: true },
  timestamp: { type: Date, required: true },
});

const tradeExcursionSchema = new mongoose.Schema(
  {
    maxFavorablePrice: { type: Number, default: null },
    maxAdversePrice: { type: Number, default: null },
    mfePoints: { type: Number, default: null },
    maePoints: { type: Number, default: null },
    mfePips: { type: Number, default: null },
    maePips: { type: Number, default: null },
    mfeR: { type: Number, default: null },
    maeR: { type: Number, default: null },
    mfePnl: { type: Number, default: null },
    maePnl: { type: Number, default: null },
    unit: { type: String, enum: ["points", "pips"], default: null },
    currency: { type: String, default: null },
    asOf: { type: Date, default: null },
    candleAsOf: { type: Date, default: null },
    candleIntervalSeconds: { type: Number, default: null },
  },
  { _id: false },
);

const tradeSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  accountId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Account",
    required: true,
  },
  marketType: { type: String, required: true },
  symbol: { type: String, required: true },
  canonicalSymbol: { type: String, default: null },
  providerSymbol: { type: String, default: null },
  dataProvider: { type: String, enum: ["binance", "yahoo", null], default: null },
  exchange: { type: String, default: null },
  instrumentName: { type: String, default: null },
  tradeDirection: { type: String, required: true },
  entryPrice: { type: Number, required: true },
  stoplossPrice: { type: Number, required: true },
  takeProfitPrice: { type: Number },
  riskType: {
    type: String,
    enum: ["dollar", "percent", "lots"],
    default: "dollar",
  },
  exitedPrice: { type: [exitedPriceSchema], default: [] },

  rr: { type: Number, default: 0 },
  pnl: { type: Number, default: 0 },
  hypotheticalPnl: { type: Number, default: null },
  hypotheticalResult: { type: String, enum: ["win", "loss", "breakeven", "pending"], default: "pending" },
  pnlReviewRequired: { type: Boolean, default: false },
  positionSize: { type: Number, default: null },
  realizedPnlBeforeMissed: { type: Number, default: null },
  slippage: { type: Number, default: 0, min: 0 },
  commission: { type: Number, default: 0, min: 0 },
  tradeResult: { type: String, default: "" },
  riskAmount: { type: Number, default: null },
  initialRiskAmount: { type: Number, default: null },
  initialStoplossPrice: { type: Number, default: null },
  excursions: { type: tradeExcursionSchema, default: null },
  riskPercent: { type: Number, default: null },
  tradeMode: {
    type: String,
    enum: ["live", "backtest"],
    default: "live",
  },
  isImported: { type: Boolean, default: false },
  balanceAfterTrade: { type: Number, default: 0 },
  tradeNumber: { type: Number, default: 0 },

  dateTime: { type: Date, required: true },
  tradeNotes: { type: String, default: "" },
  tradeStatus: { type: String, default: "" },
  session: { type: String, default: "" },
  tradeGrade: { type: String, default: "" },
  tradeConfidence: { type: Number, default: null, min: 0, max: 100 },
  confidence: { type: Number, default: null, min: 0, max: 100 },
  ruleSelfChecks: { type: mongoose.Schema.Types.Mixed, default: {} },
  tags: [
    {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tags",
    },
  ],
  strategy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Strategy",
  },
  screenshots: {
    type: [String],
    default: [],
  },
  entryTime: { type: Date, required: true },
  exitTime: { type: Date },
  durationMinutes: { type: Number, default: 0 },
  durationHours: { type: Number, default: 0 },
  durationText: { type: String, default: "" },
  exitTimestamps: { type: [exitTimestampSchema], default: [] },
  // Soft-delete and audit helpers
  deleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
  deletedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  lastModifiedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null,
  },
  lastModifiedAt: { type: Date, default: null },
});

// ✅ CRITICAL INDEXES for query performance
tradeSchema.index({ userId: 1, accountId: 1, dateTime: -1 }); // Main query pattern
tradeSchema.index({ userId: 1, tradeStatus: 1 }); // Filter by status
tradeSchema.index({ userId: 1, symbol: 1 }); // Search by symbol
tradeSchema.index({ userId: 1, tradeResult: 1 }); // Filter by result
tradeSchema.index({ dateTime: -1 }); // Sorting
tradeSchema.index({ userId: 1, accountId: 1, isImported: 1, dateTime: -1 });
tradeSchema.index({
  userId: 1,
  strategy: 1,
  tradeStatus: 1,
  accountId: 1,
  dateTime: -1,
});
tradeSchema.index({ userId: 1, session: 1, accountId: 1, dateTime: -1 }); // Session analytics

const Trade = new mongoose.model("Trade", tradeSchema);

module.exports = Trade;
