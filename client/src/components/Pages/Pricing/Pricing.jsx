import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { Navbar } from "../../Layout/Navbar";
import { Footer } from "../../Layout/Footer";
import { Seo } from "../../Seo";
import { useAuth } from "../../../store/Auth";
import { GLOBAL_PRO_PRICING, fetchPricing, formatLimit } from "../../../config/pricing";
import { PLAN_LIMITS } from "../../../config/planLimits";
import {
  createPaymentOrder,
  createCheckoutOptions,
  loadRazorpayScript,
  verifyPayment,
} from "../../../services/paymentService";
import styles from "./Pricing.module.css";

const featureRows = [
  ["Trades", PLAN_LIMITS.FREE.MAX_TRADES, PLAN_LIMITS.PRO.MAX_TRADES],
  ["Screenshots per trade", PLAN_LIMITS.FREE.MAX_SCREENSHOTS, PLAN_LIMITS.PRO.MAX_SCREENSHOTS],
  ["Trading accounts", PLAN_LIMITS.FREE.MAX_ACCOUNTS, PLAN_LIMITS.PRO.MAX_ACCOUNTS],
  ["Tags", PLAN_LIMITS.FREE.MAX_TAGS, PLAN_LIMITS.PRO.MAX_TAGS],
  ["Strategies", PLAN_LIMITS.FREE.MAX_STRATEGIES, PLAN_LIMITS.PRO.MAX_STRATEGIES],
  ["Active trading rules", PLAN_LIMITS.FREE.MAX_ACTIVE_RULES, PLAN_LIMITS.PRO.MAX_ACTIVE_RULES],
  ["Comparison dimensions", PLAN_LIMITS.FREE.MAX_COMPARE_DIMENSIONS, PLAN_LIMITS.PRO.MAX_COMPARE_DIMENSIONS],
  ["Imported trades", PLAN_LIMITS.FREE.MAX_IMPORT_TRADES, PLAN_LIMITS.PRO.MAX_IMPORT_TRADES],
];

const formatFeatureLimit = (label, value) =>
  label === "Comparison dimensions" && value === 8
    ? "All 8"
    : formatLimit(value);

export const Pricing = () => {
  const { authorizationToken, isLoggedIn, userAuthentication } = useAuth();
  const [pricing, setPricing] = useState(GLOBAL_PRO_PRICING);
  const [isLoadingPricing, setIsLoadingPricing] = useState(true);
  const [isStartingPayment, setIsStartingPayment] = useState(false);

  useEffect(() => {
    fetchPricing()
      .then((data) => setPricing(data.pricing || GLOBAL_PRO_PRICING))
      .catch(() => setPricing(GLOBAL_PRO_PRICING))
      .finally(() => setIsLoadingPricing(false));
  }, []);

  const priceLabel = useMemo(
    () => (isLoadingPricing ? "Checking your region..." : `${pricing.formattedAmount} / 30 days`),
    [isLoadingPricing, pricing],
  );

  const handleUpgrade = async () => {
    if (!isLoggedIn) {
      window.location.href = "/login";
      return;
    }

    setIsStartingPayment(true);
    const isLoaded = await loadRazorpayScript();
    if (!isLoaded) {
      toast.error("Razorpay Checkout could not load. Please try again.");
      setIsStartingPayment(false);
      return;
    }

    try {
      const order = await createPaymentOrder(authorizationToken);
      const serverAmount = order.amount / 100;
      setPricing((current) => ({
        ...current,
        currency: order.currency,
        amount: serverAmount,
        formattedAmount: `$${serverAmount.toFixed(2)}`,
      }));

      const checkout = new window.Razorpay(createCheckoutOptions({
        order,
        handler: async (response) => {
          await verifyPayment(authorizationToken, response);
          await userAuthentication();
          toast.success("PRO activated for 30 days.");
          window.location.href = "/app/dashboard";
        },
        onDismiss: () => setIsStartingPayment(false),
      }));
      checkout.open();
    } catch (error) {
      toast.error(error.message || "Unable to start checkout.");
      setIsStartingPayment(false);
    }
  };

  return (
    <div className={styles.page}>
      <Seo page="pricing" />
      <Navbar />
      <main>
        <section className={styles.hero}>
          <p className={styles.eyebrow}>SIMPLE, FOCUSED PRICING</p>
          <h1>Choose the workspace that fits your process.</h1>
          <p>
            Start with the essentials for free. Upgrade when you need more room
            to review, compare, and refine your trading decisions.
          </p>
        </section>

        <section className={styles.plans} aria-label="Plans">
          <article className={styles.planCard}>
            <p className={styles.planLabel}>FREE</p>
            <h2>Build your journal</h2>
            <p className={styles.planDescription}>A practical starting point for consistent trade review.</p>
            <div className={styles.planPrice}>$0 <span>forever</span></div>
            <Link to="/register" className={styles.secondaryButton}>Start free</Link>
            <ul>
              <li>Up to 100 trades</li>
              <li>1 trading account</li>
              <li>2 screenshots per trade</li>
              <li>Core journaling and review tools</li>
            </ul>
          </article>

          <article className={`${styles.planCard} ${styles.proCard}`}>
            <div className={styles.badge}>RECOMMENDED</div>
            <p className={styles.planLabel}>PRO</p>
            <h2>Make more of your data</h2>
            <p className={styles.planDescription}>More capacity for the workflows serious review requires.</p>
            <div className={styles.planPrice}>{priceLabel}</div>
            <button type="button" className={styles.primaryButton} onClick={handleUpgrade} disabled={isStartingPayment || isLoadingPricing}>
              {isStartingPayment ? "Opening checkout..." : isLoggedIn ? "Upgrade to PRO" : "Log in to upgrade"}
            </button>
            <p className={styles.paymentNote}>
              One-time payment. No automatic renewal. Pay again when you want to extend access.
            </p>
            <ul>
              <li>Up to 5 screenshots per trade</li>
              <li>All 8 comparison dimensions</li>
              <li>Unlimited capacity where shown below</li>
              <li>30 days of PRO access</li>
            </ul>
          </article>
        </section>

        <section className={styles.comparison} aria-labelledby="comparison-title">
          <div className={styles.sectionHeading}>
            <p className={styles.eyebrow}>WHAT’S INCLUDED</p>
            <h2 id="comparison-title">Free vs PRO</h2>
            <p>Every limit below reflects the current Kyros Journal workspace.</p>
          </div>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr><th>Capability</th><th>Free</th><th className={styles.proHeading}>PRO</th></tr>
              </thead>
              <tbody>
                {featureRows.map(([label, free, pro]) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{formatFeatureLimit(label, free)}</td>
                    <td className={styles.proCell}>{formatFeatureLimit(label, pro)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={styles.footerNote}>
          <p>Every country is charged $3.99 USD for 30 days.</p>
          <span>Razorpay Checkout remains in TEST MODE. USD availability depends on Razorpay account approval.</span>
        </section>
      </main>
      <Footer />
    </div>
  );
};
