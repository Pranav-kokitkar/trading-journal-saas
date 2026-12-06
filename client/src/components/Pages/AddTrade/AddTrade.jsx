import styles from "./addtrade.module.css";
import { TradeSetup } from "./TradeSetup";
import { TradeStatus } from "./TradeStatus";
import { AddPrice } from "./AddPrice";
import { TradeInfo } from "./TradeInfo";
import { TradeCalculator } from "./TradeCalculator";
import { useContext, useEffect, useState } from "react";
import { calculateTradeValues } from "../../../utils/tradeUtils";
import { useAuth } from "../../../store/Auth";
import { useTrades } from "../../../store/TradeContext";
import { toastHelper } from "../../../utils/toastHelper";
import { AccountContext } from "../../../context/AccountContext";
import { calculateBalanceAfterTrade } from "../../../utils/tradeBalance";
import { findInstrumentBySymbol } from "../../../utils/instrumentSymbols";
import { API_BASE_URL } from "../../../config/api";

const createInitialTrade = () => ({
  id: "",
  tradeMode: "live",
  marketType: "",
  symbol: "",
  canonicalSymbol: "",
  providerSymbol: "",
  dataProvider: "",
  exchange: "",
  instrumentName: "",
  tradedirection: "",
  entryPrice: "",
  stoplossPrice: "",
  riskType: "",
  takeProfitPrice: "",
  showCosts: false,
  slippage: "",
  commission: "",
  entryTime: "",
  tradeStatus: "live",
  exitedPrice: [],
  rr: "",
  pnl: "",
  tradeResult: "",
  riskamount: "",
  riskPercent: "",
  balanceAfterTrade: "",
  tradeNumber: "",
  dateNtime: "",
  tradeNotes: "",
  session: "",
  tradeGrade: "",
  tradeConfidence: "",
  tags: [],
  strategy: "",
  ruleSelfChecks: {},
});

export const AddTrade = () => {
  const { authorizationToken } = useAuth();
  const { AddTrade: addTradeFromContext } = useTrades();
  const { accountDetails } = useContext(AccountContext);

  const [trade, setTrade] = useState(createInitialTrade);
  const [screenshots, setScreenshots] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [manualRules, setManualRules] = useState([]);
  const accountId = accountDetails?._id;

  useEffect(() => {
    const controller = new AbortController();
    setManualRules([]);
    setTrade((prev) => ({ ...prev, ruleSelfChecks: {} }));

    if (!accountId || !authorizationToken) return () => controller.abort();

    const query = new URLSearchParams({ accountId, enabled: "true", limit: "50" });
    const loadManualRules = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/compliance/rules?${query}`, {
          headers: { Authorization: authorizationToken },
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to load manual trading rules");
        const rules = Array.isArray(data) ? data : (data.rules || []);
        setManualRules(rules.filter((rule) => rule.enabled && rule.evaluationMode === "manual"));
      } catch (error) {
        if (error.name !== "AbortError") {
          toastHelper.error(error.message || "Unable to load manual trading rules");
        }
      }
    };

    loadManualRules();
    return () => controller.abort();
  }, [accountId, authorizationToken]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setTrade((prev) => {
      const next = {
        ...prev,
        [name]: type === "checkbox" ? checked : value,
      };
      if (name === "symbol" || name === "marketType") {
        next.canonicalSymbol = "";
        next.providerSymbol = "";
        next.dataProvider = "";
        next.exchange = "";
        next.instrumentName = "";
      }
      if (name === "marketType") next.symbol = "";
      if (name === "symbol") {
        const matchedInstrument = findInstrumentBySymbol(
          prev.marketType,
          value,
        );
        if (matchedInstrument) {
          next.canonicalSymbol = matchedInstrument.canonicalSymbol;
          next.providerSymbol = matchedInstrument.providerSymbol;
          next.dataProvider = matchedInstrument.dataProvider;
          next.exchange = matchedInstrument.exchange || "";
          next.instrumentName = matchedInstrument.name;
        }
      }
      return next;
    });
  };

  const handleInstrumentSelect = (instrument) => {
    setTrade((prev) => ({
      ...prev,
      marketType: instrument.marketType,
      symbol: instrument.displaySymbol,
      canonicalSymbol: instrument.canonicalSymbol,
      providerSymbol: instrument.providerSymbol,
      dataProvider: instrument.dataProvider,
      exchange: instrument.exchange || "",
      instrumentName: instrument.name,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (isSubmitting) return;

    const accountId = accountDetails?._id;
    if (!accountId) {
      toastHelper.warning("Please select an account before adding a trade.");
      return;
    }

    if (!authorizationToken || !authorizationToken.startsWith("Bearer ")) {
      toastHelper.error("You are not authenticated. Please log in.");
      return;
    }

    const totalVolume = Array.isArray(trade.exitedPrice)
      ? trade.exitedPrice.reduce((sum, lvl) => sum + Number(lvl.volume || 0), 0)
      : 0;

    if (trade.tradeStatus === "exited" && totalVolume !== 100) {
      toastHelper.warning("Total exit volume must equal 100%");
      return;
    }

    const prevBalance = Number(accountDetails?.currentBalance || 0);
    const prevTotalTrades = Number(accountDetails?.totalTrades || 0);
    const entrySource = trade.entryTime || trade.tradeDate || new Date();
    const entryDate = new Date(entrySource);
    const now = new Date();
    if (entryDate.getTime() > now.getTime()) {
      toastHelper.warning("Entry time cannot be in the future.");
      return;
    }

    const entryIso = Number.isNaN(entryDate.getTime())
      ? new Date().toISOString()
      : entryDate.toISOString();

    const { pnl: netPnl, rr, riskamount } = calculateTradeValues({
      trade,
      accountBalance: prevBalance,
    });

    let tradeResult = "breakeven";
    if (netPnl > 0) tradeResult = "win";
    else if (netPnl < 0) tradeResult = "loss";

    const riskPercent =
      riskamount && prevBalance
        ? Number(((riskamount / prevBalance) * 100).toFixed(2))
        : 0;

    const normalizedExits = Array.isArray(trade.exitedPrice)
      ? trade.exitedPrice
          .map((ep) => {
            const price = Number(ep.price);
            const volume = Number(ep.volume);
            const timestamp = ep.timestamp ? new Date(ep.timestamp) : new Date(entryIso);
            if (Number.isNaN(price) || Number.isNaN(volume)) return null;
            if (Number.isNaN(timestamp.getTime())) return null;
            return { price, volume, timestamp: timestamp.toISOString() };
          })
          .filter(Boolean)
      : [];

    const invalidExitTime = normalizedExits.some(
      (exit) => new Date(exit.timestamp).getTime() < entryDate.getTime(),
    );

    if (invalidExitTime) {
      toastHelper.warning("Exit time cannot be earlier than entry time.");
      return;
    }

    const normalizedDirection = (trade.tradedirection || "")
      .toString()
      .trim()
      .toLowerCase();
    const normalizedStatus = (trade.tradeStatus || "")
      .toString()
      .trim()
      .toLowerCase();
    const isMissedTrade = normalizedStatus === "missed";
    const normalizedTradeMode = String(trade.tradeMode || "live")
      .trim()
      .toLowerCase();
    const isCapitalTrade = !isMissedTrade && normalizedTradeMode !== "backtest";

    const effectivePnl = isMissedTrade ? 0 : Number(netPnl || 0);
    const effectiveHypotheticalPnl = isMissedTrade
      ? Array.isArray(trade.exitedPrice) && trade.exitedPrice.length > 0
        ? Number(netPnl || 0)
        : null
      : null;
    const effectiveTradeResult = isMissedTrade ? "missed" : tradeResult;
    const effectiveBalanceAfterTrade = calculateBalanceAfterTrade({
      trade: { tradeStatus: normalizedStatus, exitedPrice: normalizedExits },
      currentBalance: prevBalance,
      realizedPnl: effectivePnl,
      isCapitalTrade,
    });

    const confidenceStateValue = trade.tradeConfidence;
    const isConfidenceSet =
      confidenceStateValue !== "" &&
      confidenceStateValue !== null &&
      confidenceStateValue !== undefined;
    const normalizedConfidence = isConfidenceSet
      ? Number(confidenceStateValue)
      : null;

    const normalizedTrade = {
      marketType: (trade.marketType || "").toString(),
      symbol: (trade.symbol || "").toString(),
      canonicalSymbol: trade.canonicalSymbol || undefined,
      providerSymbol: trade.providerSymbol || undefined,
      dataProvider: trade.dataProvider || undefined,
      exchange: trade.exchange || undefined,
      instrumentName: trade.instrumentName || undefined,
      tradeDirection: normalizedDirection,
      entryPrice: Number(trade.entryPrice || 0),
      stoplossPrice: Number(trade.stoplossPrice || 0),
      takeProfitPrice:
        trade.takeProfitPrice === "" || trade.takeProfitPrice == null
          ? undefined
          : Number(trade.takeProfitPrice),
      slippage: isMissedTrade
        ? 0
        : trade.showCosts
          ? Number(trade.slippage || 0)
          : 0,
      commission: isMissedTrade
        ? 0
        : trade.showCosts
          ? Number(trade.commission || 0)
          : 0,
      riskType: (trade.riskType || "").toString(),
      exitedPrice: normalizedExits,
      rr: Number(rr || 0),
      pnl: Number(effectivePnl || 0),
      hypotheticalPnl: effectiveHypotheticalPnl,
      hypotheticalResult:
        effectiveHypotheticalPnl == null
          ? "pending"
          : effectiveHypotheticalPnl > 0
            ? "win"
            : effectiveHypotheticalPnl < 0
              ? "loss"
              : "breakeven",
      tradeResult: effectiveTradeResult,
      tradeMode: normalizedTradeMode,
      riskAmount: isMissedTrade
        ? 0
        : Number(riskamount ?? trade.riskamount ?? trade.riskAmount ?? 0),
      riskPercent: isMissedTrade ? 0 : Number(riskPercent || 0),
      positionSize:
        trade.positionSize == null || trade.positionSize === ""
          ? undefined
          : Number(trade.positionSize),
      balanceAfterTrade: Number(effectiveBalanceAfterTrade),
      tradeNumber: Number(prevTotalTrades + 1),
      dateTime: entryIso,
      entryTime: entryIso,
      exitTime:
        trade.tradeStatus === "exited" && normalizedExits.length > 0
          ? new Date(
              normalizedExits.reduce((latest, exit) => {
                const current = new Date(exit.timestamp).getTime();
                return current > latest ? current : latest;
              }, 0),
            ).toISOString()
          : undefined,
      exitTimestamps: trade.tradeStatus === "exited" ? normalizedExits : [],
      tradeNotes: trade.tradeNotes || "",
      tradeStatus: normalizedStatus,
      session: (trade.session || "").toString().trim().toLowerCase(),
      accountId,
      tags: trade.tags || [],
      strategy: trade.strategy || undefined,
      tradeGrade: (trade.tradeGrade || "").toString().trim().toUpperCase(),
      tradeConfidence: normalizedConfidence,
      confidence: normalizedConfidence,
      ruleSelfChecks: Object.fromEntries(
        manualRules.map((rule) => [
          rule._id,
          trade.ruleSelfChecks?.[rule._id] || "pending",
        ]),
      ),
    };

    if (
      !isConfidenceSet ||
      normalizedTrade.confidence === "" ||
      normalizedTrade.confidence === null ||
      normalizedTrade.confidence === undefined ||
      Number.isNaN(normalizedTrade.confidence)
    ) {
      normalizedTrade.tradeConfidence = null;
      normalizedTrade.confidence = null;
    }

    console.log("🔍 [DEBUG] RAW CONFIDENCE STATE VALUE:", confidenceStateValue, typeof confidenceStateValue);
    console.log("🚨 [DEBUG] FULL TRADE SUBMISSION PAYLOAD:", normalizedTrade);
    console.log("💾 [DEBUG] POST-CLEANUP PAYLOAD CONFIDENCE BEING SENT TO DB:", normalizedTrade.confidence);

    if (
      !normalizedTrade.marketType ||
      !normalizedTrade.symbol ||
      !normalizedTrade.tradeDirection
    ) {
      toastHelper.warning("Please fill market type, symbol and trade direction.");
      return;
    }

    if (
      normalizedTrade.entryPrice === 0 ||
      Number.isNaN(normalizedTrade.entryPrice) ||
      normalizedTrade.stoplossPrice === 0 ||
      Number.isNaN(normalizedTrade.stoplossPrice)
    ) {
      toastHelper.warning("Entry price and stoploss price must be valid numbers.");
      return;
    }

    try {
      setIsSubmitting(true);
      await addTradeFromContext(normalizedTrade, screenshots);
    } catch {
      toastHelper.error("Failed to add trade");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className={`${styles.addtrade} app-page`}>
      <form onSubmit={handleSubmit}>
        <PageHeading />

        <div className={styles.addtradeGrid}>
          <div className={styles.leftColumn}>
            <TradeSetup
              trade={trade}
              handleChange={handleChange}
              onInstrumentSelect={handleInstrumentSelect}
            />
            <AddPrice trade={trade} handleChange={handleChange} />
            <TradeStatus
              trade={trade}
              handleChange={handleChange}
              onExitChange={(levels) =>
                setTrade((prev) => ({ ...prev, exitedPrice: levels }))
              }
            />
            <div className={styles.summarySection}>
              <TradeCalculator trade={trade} setTrade={setTrade} />
            </div>
            {manualRules.length > 0 && (
              <section className={`${styles.card} ${styles.ruleChecklist}`} aria-labelledby="rule-checklist-heading">
                <h3 id="rule-checklist-heading" className={styles.sectionHeader}>Rule Checklist</h3>
                <p className={styles.ruleChecklistIntro}>Mark how you followed each manual self-check rule for this trade.</p>
                <div className={styles.ruleChecklistList}>
                  {manualRules.map((rule) => {
                    const status = trade.ruleSelfChecks?.[rule._id];
                    return (
                      <div className={styles.ruleChecklistItem} key={rule._id}>
                        <div className={styles.ruleChecklistCopy}>
                          <strong>{rule.name}</strong>
                          {rule.description && <span>{rule.description}</span>}
                        </div>
                        <div className={styles.ruleChecklistChoices}>
                          <button
                            type="button"
                            className={status === "passed" ? styles.followedActive : ""}
                            aria-pressed={status === "passed"}
                            onClick={() => setTrade((prev) => ({
                              ...prev,
                              ruleSelfChecks: { ...prev.ruleSelfChecks, [rule._id]: "passed" },
                            }))}
                          >
                            Followed
                          </button>
                          <button
                            type="button"
                            className={status === "violated" ? styles.brokenActive : ""}
                            aria-pressed={status === "violated"}
                            onClick={() => setTrade((prev) => ({
                              ...prev,
                              ruleSelfChecks: { ...prev.ruleSelfChecks, [rule._id]: "violated" },
                            }))}
                          >
                            Broken
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
            <TradeInfo
              trade={trade}
              handleChange={handleChange}
              screenshots={screenshots}
              setScreenshots={setScreenshots}
            />
          </div>
        </div>

        <div className={styles.formFooter}>
          <Buttons setTrade={setTrade} isSubmitting={isSubmitting} />
        </div>
      </form>
    </section>
  );
};

const PageHeading = () => (
  <div className={`${styles.heading} app-page-heading`}>
    <h2 className={`${styles.title} app-page-title`}>
      Add <span>Trade</span>
    </h2>
    <p className="app-page-subtitle">
      Fill in the details below to log a new trade to your journal.
    </p>
  </div>
);

const Buttons = ({ setTrade, isSubmitting }) => (
  <div className={styles.btncontainer}>
    <button
      type="reset"
      disabled={isSubmitting}
      onClick={() => setTrade(createInitialTrade())}
    >
      Clear All
    </button>
    <button type="submit" disabled={isSubmitting}>
      {isSubmitting ? "Adding..." : "Add Trade"}
    </button>
  </div>
);
