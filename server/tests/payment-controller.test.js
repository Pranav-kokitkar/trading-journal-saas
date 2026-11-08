const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const path = require("path");

const controllerPath = path.resolve(__dirname, "../controllers/payment-controller.js");
const razorpayPath = path.resolve(__dirname, "../config/razorpay.js");
const userModelPath = path.resolve(__dirname, "../models/user-model.js");
const paymentModelPath = path.resolve(__dirname, "../models/payment-model.js");

const response = () => ({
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

const loadController = ({ existingPayment = null, order, payment }) => {
  const calls = {
    createdPayment: null,
    updatedUser: null,
    fetchedOrder: null,
    fetchedPayment: null,
  };
  const razorpay = {
    orders: {
      create: async (options) => ({
        id: "order_new",
        amount: options.amount,
        currency: options.currency,
        notes: options.notes,
      }),
      fetch: async (orderId) => {
        calls.fetchedOrder = orderId;
        return order;
      },
    },
    payments: {
      fetch: async (paymentId) => {
        calls.fetchedPayment = paymentId;
        return payment;
      },
    },
  };
  const user = {
    _id: "user-1",
    plan: "free",
    planExpiresAt: null,
  };
  const User = {
    findById: async () => user,
    findByIdAndUpdate: async (userId, update) => {
      calls.updatedUser = { userId, update };
      return user;
    },
  };
  const Payment = {
    findOne: async () => existingPayment,
    create: async (record) => {
      calls.createdPayment = record;
      return record;
    },
  };

  require.cache[razorpayPath] = { id: razorpayPath, filename: razorpayPath, loaded: true, exports: razorpay };
  require.cache[userModelPath] = { id: userModelPath, filename: userModelPath, loaded: true, exports: User };
  require.cache[paymentModelPath] = { id: paymentModelPath, filename: paymentModelPath, loaded: true, exports: Payment };
  delete require.cache[controllerPath];

  return { controller: require(controllerPath), calls, user };
};

const sign = (orderId, paymentId) =>
  crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

test("rejects invalid payment signatures", () => {
  process.env.RAZORPAY_KEY_SECRET = "test-secret";
  const { controller } = loadController({});
  assert.equal(controller.hasValidSignature("order-1", "payment-1", "invalid"), false);
});

test("creates the fixed backend-priced USD order", async () => {
  process.env.RAZORPAY_KEY_ID = "test-key";
  const { controller } = loadController({});
  const result = response();

  await controller.createOrder({
    userID: "user-1",
    headers: { "cf-ipcountry": "IN" },
    body: { amount: 1, currency: "INR", country: "IN" },
  }, result);

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.amount, 399);
  assert.equal(result.body.currency, "USD");
  assert.deepEqual(result.body.orderId, "order_new");
});

test("verifies a captured payment and activates one month of Pro", async () => {
  process.env.RAZORPAY_KEY_SECRET = "test-secret";
  const { controller, calls } = loadController({
    order: {
      amount: 399,
      currency: "USD",
      notes: { userId: "user-1", pricingCode: "global-pro" },
    },
    payment: {
      order_id: "order-1",
      amount: 399,
      currency: "USD",
      status: "captured",
    },
  });
  const result = response();

  await controller.verifyPayment({
    userID: "user-1",
    body: {
      razorpay_order_id: "order-1",
      razorpay_payment_id: "payment-1",
      razorpay_signature: sign("order-1", "payment-1"),
    },
  }, result);

  assert.equal(result.statusCode, 200);
  assert.equal(calls.createdPayment.amount, 3.99);
  assert.equal(calls.updatedUser.update.plan, "pro");
  const duration = calls.updatedUser.update.planExpiresAt.getTime() - Date.now();
  assert.ok(duration > (30 * 24 * 60 * 60 * 1000) - 1000);
  assert.ok(duration <= 30 * 24 * 60 * 60 * 1000);
});

test("rejects a payment that is not captured or belongs to another order", async () => {
  process.env.RAZORPAY_KEY_SECRET = "test-secret";
  const { controller, calls } = loadController({
    order: {
      amount: 399,
      currency: "USD",
      notes: { userId: "user-1", pricingCode: "global-pro" },
    },
    payment: {
      order_id: "other-order",
      amount: 399,
      currency: "USD",
      status: "failed",
    },
  });
  const result = response();

  await controller.verifyPayment({
    userID: "user-1",
    body: {
      razorpay_order_id: "order-1",
      razorpay_payment_id: "payment-1",
      razorpay_signature: sign("order-1", "payment-1"),
    },
  }, result);

  assert.equal(result.statusCode, 400);
  assert.equal(calls.createdPayment, null);
  assert.equal(calls.updatedUser, null);
});

test("creates the same USD order regardless of country headers", async () => {
  process.env.RAZORPAY_KEY_ID = "test-key";
  const { controller } = loadController({});
  const result = response();

  await controller.createOrder({
    userID: "user-1",
    headers: { "cf-ipcountry": "US" },
    body: { amount: 1, currency: "INR", country: "IN" },
  }, result);

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.amount, 399);
  assert.equal(result.body.currency, "USD");
  assert.equal(result.body.pricingCode, "global-pro");
});

test("does not apply an already recorded payment twice", async () => {
  process.env.RAZORPAY_KEY_SECRET = "test-secret";
  const { controller, calls } = loadController({
    existingPayment: { userId: "user-1", status: "success" },
  });
  const result = response();

  await controller.verifyPayment({
    userID: "user-1",
    body: {
      razorpay_order_id: "order-1",
      razorpay_payment_id: "payment-1",
      razorpay_signature: sign("order-1", "payment-1"),
    },
  }, result);

  assert.equal(result.statusCode, 200);
  assert.equal(calls.fetchedOrder, null);
  assert.equal(calls.updatedUser, null);
});
