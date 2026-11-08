import React, { useEffect, useState } from "react";
import styles from "./Upgrade.module.css";
import { useAuth } from "../../../store/Auth";
import toast from "react-hot-toast";
import { GLOBAL_PRO_PRICING, fetchPricing } from "../../../config/pricing";
import {
  createPaymentOrder,
  createCheckoutOptions,
  loadRazorpayScript,
  verifyPayment,
} from "../../../services/paymentService";

export const Upgrade = () => {
  const [pricing, setPricing] = useState(GLOBAL_PRO_PRICING);

  useEffect(() => {
    fetchPricing()
      .then((data) => setPricing(data.pricing || GLOBAL_PRO_PRICING))
      .catch(() => setPricing(GLOBAL_PRO_PRICING));
  }, []);

  const { authorizationToken } = useAuth(); // Bearer token

  const handlePayment = async () => {
    // 1. Load Razorpay SDK
    const isLoaded = await loadRazorpayScript();
    if (!isLoaded) {
      toast.error("Razorpay SDK failed to load. Check your internet.");
      return;
    }

    try {
      const data = await createPaymentOrder(authorizationToken);

      // 3. Razorpay options
      const options = createCheckoutOptions({
        order: data,
        handler: async function (response) {

          try {
            await verifyPayment(authorizationToken, response);
            toast.success("Payment verified! Pro activated.");
            window.location.href = "/app/dashboard";
          } catch {
             toast.error("Verification error. Contact support.");
          }
        },
      });

      // 4. Open Razorpay checkout
      const razorpay = new window.Razorpay(options);
      razorpay.open();
    } catch {
      toast.error("Something went wrong. Please try again.");
    }
  };

  return (
    <div className={`${styles.upgradePage} app-page`}>
      {/* Page Header */}
      <header className={`${styles.header} app-page-heading`}>
        <h1 className="app-page-title">Upgrade <span>to Pro</span></h1>
        <p className="app-page-subtitle">
          Unlock advanced journaling tools and performance insights to trade
          with clarity.
        </p>
      </header>

      {/* Why Pro Section */}
      <section className={styles.whyPro}>
        <h2>Why Upgrade to Pro</h2>
        <ul>
          <li>Identify exactly what's working and what's not</li>
          <li>Remove weak trades and improve consistency</li>
          <li>Trade with data instead of guesswork</li>
        </ul>
      </section>

      {/* Pro Plan Card */}
      <section className={styles.planCard}>
        <h2>Pro Plan</h2>
        <p className={styles.contextLine}>Everything you need to improve your trading performance</p>

        <div className={styles.recommendedLabel}>
          Recommended for serious traders
        </div>

        <ul className={styles.features}>
          <li>Track more trades without restrictions</li>
          <li>Find exactly what's working and what's not</li>
          <li>Manage multiple trading accounts in one place</li>
          <li>Upload up to 5 screenshots per trade</li>
          <li className={styles.highlighted}>See your strongest edge and weakest patterns</li>
        </ul>

        {/* Pricing Divider */}
        <div className={styles.pricingDivider}></div>

        {/* Pricing */}
        <div className={styles.pricing}>
          <span className={styles.price}>{pricing.formattedAmount}</span>
          <span className={styles.billing}>/ 30 days</span>
        </div>

        {/* CTA */}
        <button className={styles.primaryBtn} onClick={handlePayment}>
          Upgrade to Pro
        </button>

        {/* Trust */}
        <p className={styles.note}>One-time payment · 30 days of access · No automatic renewal</p>
      </section>
    </div>
  );
};
