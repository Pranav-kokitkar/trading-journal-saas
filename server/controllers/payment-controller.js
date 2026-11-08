const crypto = require("crypto");
const razorpay = require("../config/razorpay");
const User = require("../models/user-model");
const Payment = require("../models/payment-model");
const { GLOBAL_PRO_PRICING } = require("../config/pricing");

const isSameUser = (value, userId) => String(value || "") === String(userId);

const hasValidSignature = (orderId, paymentId, signature) => {
  const generatedSignature = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  if (generatedSignature.length !== signature.length) return false;

  return crypto.timingSafeEqual(
    Buffer.from(generatedSignature, "hex"),
    Buffer.from(signature, "hex"),
  );
};

const createOrder = async (req, res) => {
  try {
    const options = {
      amount: GLOBAL_PRO_PRICING.amountInSubunits,
      currency: GLOBAL_PRO_PRICING.currency,
      receipt: `receipt_${Date.now()}`,
      notes: {
        userId: String(req.userID),
        plan: "pro",
        pricingCode: GLOBAL_PRO_PRICING.code,
      },
    };

    const order = await razorpay.orders.create(options);

    return res.status(200).json({
      success: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      pricingCode: GLOBAL_PRO_PRICING.code,
      key: process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    console.error("Razorpay order creation failed:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create order. Please try again.",
    });
  }
};

const verifyPayment = async (req, res) => {
  try {
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature } =
      req.body;

    if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature) {
      return res.status(400).json({
        success: false,
        message: "Payment verification data missing",
      });
    }

    if (!hasValidSignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    )) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment signature",
      });
    }

    const existingPayment = await Payment.findOne({
      paymentId: razorpay_payment_id,
    });
    if (existingPayment) {
      if (!isSameUser(existingPayment.userId, req.userID)) {
        return res.status(409).json({
          success: false,
          message: "Payment is already associated with another user",
        });
      }
      if (existingPayment.status !== "success") {
        return res.status(400).json({
          success: false,
          message: "Payment was previously recorded as failed",
        });
      }

      return res.status(200).json({
        success: true,
        message: "Payment already verified. Pro is active.",
      });
    }

    const [order, payment] = await Promise.all([
      razorpay.orders.fetch(razorpay_order_id),
      razorpay.payments.fetch(razorpay_payment_id),
    ]);

    if (
      !order ||
      order.notes?.pricingCode !== GLOBAL_PRO_PRICING.code ||
      order.amount !== GLOBAL_PRO_PRICING.amountInSubunits ||
      order.currency !== GLOBAL_PRO_PRICING.currency ||
      !isSameUser(order.notes?.userId, req.userID)
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment order is invalid",
      });
    }

    if (
      !payment ||
      payment.order_id !== razorpay_order_id ||
      payment.amount !== GLOBAL_PRO_PRICING.amountInSubunits ||
      payment.currency !== GLOBAL_PRO_PRICING.currency ||
      payment.status !== "captured"
    ) {
      return res.status(400).json({
        success: false,
        message: "Payment was not captured",
      });
    }

    const userId = req.userID;
    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Record the payment before changing access so a payment can only be applied once.
    try {
      await Payment.create({
        userId: user._id,
        orderId: razorpay_order_id,
        paymentId: razorpay_payment_id,
        amount: GLOBAL_PRO_PRICING.amount,
        currency: GLOBAL_PRO_PRICING.currency,
        status: "success",
      });
    } catch (error) {
      if (error?.code === 11000) {
        const duplicatePayment = await Payment.findOne({
          $or: [
            { paymentId: razorpay_payment_id },
            { orderId: razorpay_order_id },
          ],
        });
        if (
          !duplicatePayment ||
          !isSameUser(duplicatePayment.userId, req.userID)
        ) {
          return res.status(409).json({
            success: false,
            message: "Payment is already associated with another user",
          });
        }
        if (duplicatePayment.status !== "success") {
          return res.status(400).json({
            success: false,
            message: "Payment was previously recorded as failed",
          });
        }

        return res.status(200).json({
          success: true,
          message: "Payment already verified. Pro is active.",
        });
      }
      throw error;
    }

    // Extend an active paid term; otherwise start a new 30-day term.
    const now = new Date();

    const baseDate =
      user.plan === "pro" && user.planExpiresAt && user.planExpiresAt > now
        ? user.planExpiresAt
        : now;

    const expiresAt = new Date(baseDate.getTime() + 30 * 24 * 60 * 60 * 1000);

    await User.findByIdAndUpdate(userId, {
      plan: "pro",
      planExpiresAt: expiresAt,
    });

    return res.status(200).json({
      success: true,
      message: "Payment verified. Pro activated.",
    });
  } catch (error) {
    console.error("Payment verification failed:", error);

    return res.status(500).json({
      success: false,
      message: "Payment verification failed",
    });
  }
};

module.exports = {
  createOrder,
  verifyPayment,
  hasValidSignature,
};
