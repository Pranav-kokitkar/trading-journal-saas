const express = require("express");
const {
  createOrder,
  verifyPayment,
} = require("../controllers/payment-controller");
const { GLOBAL_PRO_PRICING } = require("../config/pricing");
const authMiddleware = require("../middleware/auth-middleware");
const router = express.Router();

router.route("/pricing").get(async (req, res) => {
  res.json({
    pricing: GLOBAL_PRO_PRICING,
  });
});

router.route("/create-order").post(authMiddleware, createOrder);

router.route("/verify").post(authMiddleware, verifyPayment);

module.exports = router;
