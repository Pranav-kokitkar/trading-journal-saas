// src/components/Pages/Dashboard/Dashboard.jsx
import { useContext, useMemo, useState } from "react";
import styles from "./dashboard.module.css";
import EquityCurveChart from "./EquityCurveChart";
import WinLossChart from "./WinLossChart";
import PnLChart from "./PnLChart";
import RiskChart from "./RiskChart";
import DirectionChart from "./DirectionChart";
import {
  ResponsiveContainer,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Bar,
} from "recharts";

import { useTrades } from "../../../store/TradeContext"; 
import { UserContext } from "../../../context/UserContext";
import { AccountContext } from "../../../context/AccountContext";
import { calculatePerformance } from "../../../utils/Performance";
import { SkeletonCard, SkeletonChart, SkeletonText } from "../../ui/skeleton/Skeleton";
import { useUnrealizedMetrics } from "../../../hooks/useUnrealizedMetrics";
import { useHistoricalTradeExcursions } from "../../../hooks/useHistoricalCandles";
import {
  buildKeyInsights,
  calculateTradeExcursionAnalytics,
  getDashboardTradeId,
  getNextOpenPositionCount,
  resolveLivePriceDisplay,
  summarizeLiveTrades,
} from "../../../utils/dashboardMetrics.js";
import InfoTooltip from "./InfoTooltip";

const formatLabel = (value, fallback) => {
  const text = String(value || "").trim();
  if (!text) return fallback;
  const formatted = text
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
  if (formatted.toLowerCase() === "newyork") return "New York";
  if (formatted.toLowerCase() === "unknown session") return "Off-Session";
  return formatted;
};
const normalizeDirection = (trade) => {
  const raw = String(trade?.tradeDirection || trade?.tradedirection || "").toLowerCase();
  if (raw === "buy" || raw === "long") return "Long";
  if (raw === "sell" || raw === "short") return "Short";
  return "Unknown";
};

const getTradeOutcome = (trade) => {
  const result = String(trade?.tradeResult || "").toLowerCase();
  if (result === "win") return "win";
  if (result === "loss") return "loss";
  const pnl = Number(trade?.pnl || 0);
  if (pnl > 0) return "win";
  if (pnl < 0) return "loss";
  return "breakeven";
};

const isCapitalTrade = (trade) => {
  const status = String(trade?.tradeStatus || "").toLowerCase().trim();
  if (status === "missed") return false;

  const tradeMode = String(
    trade?.tradeMode || trade?.tradeType || trade?.trade_type || "",
  )
    .toLowerCase()
    .trim();

  return tradeMode !== "backtest";
};

const DATE_FILTERS = [
  { value: "1D", label: "1D" },
  { value: "7D", label: "7D" },
  { value: "30D", label: "30D" },
  { value: "90D", label: "90D" },
  { value: "YTD", label: "YTD" },
  { value: "ALL", label: "All Time" },
];
const FINISHED_STATUSES = new Set(["closed", "exited"]);

const getTradeDate = (trade) => {
  const value = trade?.entryTime || trade?.dateTime || trade?.dateNtime;
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const getStrategyName = (trade) => {
  const strategy = trade?.strategy;
  if (typeof strategy === "object") return String(strategy?.name || "").trim();
  return String(strategy || "").trim();
};

const isWithinDateFilter = (trade, filter) => {
  if (filter === "ALL") return true;

  const tradeDate = getTradeDate(trade);
  if (!tradeDate) return false;

  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (filter === "YTD") {
    return tradeDate >= new Date(now.getFullYear(), 0, 1);
  }

  const days = Number.parseInt(filter, 10);
  if (!Number.isFinite(days)) return true;

  start.setDate(start.getDate() - (days - 1));
  return tradeDate >= start && tradeDate <= now;
};

const formatPnl = (value) => {
  const amount = Number(value || 0);
  const sign = amount >= 0 ? "+" : "-";
  return `${sign}$${Math.abs(amount).toFixed(2)}`;
};

const formatCurrency = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "$0.00";
  return `$${amount.toFixed(2)}`;
};

const formatAxisCurrency = (value) => {
  const amount = Math.round(Number(value) || 0);
  return `${amount < 0 ? "-$" : "$"}${Math.abs(amount).toLocaleString("en-US")}`;
};

const formatPercent = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "0.00%";
  return `${amount.toFixed(2)}%`;
};

const isFiniteValue = (value) =>
  value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));

const formatPrice = (value) =>
  isFiniteValue(value)
    ? Number(value).toLocaleString("en-US", { maximumFractionDigits: 8 })
    : "Unavailable";

const formatQuoteTimestamp = (value) => {
  if (!isFiniteValue(value)) return "";
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

const getQuoteStatusLabel = (display) => {
  const updatedAt = formatQuoteTimestamp(display.asOf);
  if (display.status === "fresh") {
    return updatedAt ? `Fresh price · updated ${updatedAt}` : "Fresh price";
  }
  if (display.status === "market-closed") {
    return updatedAt
      ? `Market closed · last available price · ${updatedAt}`
      : "Market closed · last available price";
  }
  return "Price temporarily unavailable";
};

const formatR = (value) =>
  isFiniteValue(value)
    ? `${Number(value) > 0 ? "+" : ""}${Number(value).toFixed(2)}R`
    : "Unavailable";

const formatAvailablePercent = (value) =>
  isFiniteValue(value) ? `${Number(value).toFixed(2)}%` : "Unavailable";

const formatExcursionDistance = (excursion, metric) => {
  if (!excursion) return "Unavailable";
  const pipValue = excursion[`${metric}Pips`];
  const pointValue = excursion[`${metric}Points`];
  const value = isFiniteValue(pipValue) ? pipValue : pointValue;
  if (!isFiniteValue(value)) return "Unavailable";
  const unit = isFiniteValue(pipValue) ? "pips" : "points";
  return `${Number(value).toFixed(unit === "pips" ? 1 : 2)} ${unit}`;
};

const buildSessionEdgeData = (trades) => {
  const grouped = new Map();

  trades.forEach((trade) => {
    const key = formatLabel(trade?.session, "Off-Session");
    if (!grouped.has(key)) {
      grouped.set(key, {
        session: key,
        totalTrades: 0,
        wins: 0,
        totalPnL: 0,
      });
    }

    const current = grouped.get(key);
    const pnl = Number(trade?.pnl || 0);
    const outcome = getTradeOutcome(trade);

    current.totalTrades += 1;
    if (outcome === "win") current.wins += 1;
    current.totalPnL += Number.isFinite(pnl) ? pnl : 0;
  });

  return Array.from(grouped.values())
    .map((item) => ({
      ...item,
      winRate:
        item.totalTrades > 0 ? Number(((item.wins / item.totalTrades) * 100).toFixed(2)) : 0,
      totalPnL: Number(item.totalPnL.toFixed(2)),
    }))
    .sort((a, b) => b.totalTrades - a.totalTrades || b.totalPnL - a.totalPnL)
    .slice(0, 6);
};

const buildEfficiencyStats = (trades) => {
  const validDurations = trades
    .map((trade) => {
      const durationHours = Number(trade?.durationHours);
      if (Number.isFinite(durationHours) && durationHours > 0) {
        return durationHours;
      }

      const durationMinutes = Number(trade?.durationMinutes);
      if (Number.isFinite(durationMinutes) && durationMinutes > 0) {
        return durationMinutes / 60;
      }

      return null;
    })
    .filter((value) => Number.isFinite(value) && value > 0);

  const avgDurationHours =
    validDurations.length > 0
      ? validDurations.reduce((sum, value) => sum + value, 0) / validDurations.length
      : 0;

  const bucket =
    avgDurationHours <= 0
      ? "No duration data"
      : avgDurationHours < 0.75
        ? "Scalping window"
        : avgDurationHours < 4
          ? "Intraday window"
          : avgDurationHours < 24
            ? "Swing window"
            : "Position window";

  return {
    averageDurationHours: avgDurationHours,
    bucket,
    sampledTrades: validDurations.length,
  };
};

export const Dashboard = () => {
  const { userDetails } = useContext(UserContext);
  const {accountDetails} = useContext(AccountContext);

  // Read trades from TradeContext (fallback to empty array)
  const {
    accountTrades = [],
    loading: chartsLoading = false,
  } = useTrades() || {};
  const [dateFilter, setDateFilter] = useState("30D");
  const [strategyFilter, setStrategyFilter] = useState("");

  const openTrades = useMemo(
    () =>
      (Array.isArray(accountTrades) ? accountTrades : []).filter(
        (trade) =>
          String(trade?.tradeStatus || "").trim().toLowerCase() === "live" &&
          isCapitalTrade(trade) &&
          (!strategyFilter || getStrategyName(trade) === strategyFilter),
      ),
    [accountTrades, strategyFilter],
  );
  const unrealizedMetrics = useUnrealizedMetrics(accountTrades);
  const liveSummary = useMemo(
    () => summarizeLiveTrades(openTrades, unrealizedMetrics),
    [openTrades, unrealizedMetrics],
  );

  // Filter only capital trades for charts and performance-sensitive visuals
  const closedTrades = useMemo(
    () =>
      Array.isArray(accountTrades)
        ? accountTrades.filter((t) =>
            FINISHED_STATUSES.has(String(t.tradeStatus || "").toLowerCase()) &&
            isCapitalTrade(t) &&
            isWithinDateFilter(t, dateFilter) &&
            (!strategyFilter || getStrategyName(t) === strategyFilter),
          )
        : [],
    [accountTrades, dateFilter, strategyFilter],
  );
  const historicalExcursions = useHistoricalTradeExcursions(closedTrades);
  const outcomeCounts = useMemo(
    () =>
      closedTrades.reduce(
        (counts, trade) => {
          const outcome = String(trade?.tradeResult || "").toLowerCase().trim();
          if (outcome === "win") counts.wins += 1;
          else if (outcome === "loss") counts.losses += 1;
          else if (outcome === "breakeven") counts.breakevens += 1;
          return counts;
        },
        { wins: 0, losses: 0, breakevens: 0 },
      ),
    [closedTrades],
  );

  const strategyOptions = useMemo(() => {
    const names = new Set();
    (Array.isArray(accountTrades) ? accountTrades : []).forEach((trade) => {
      const name = getStrategyName(trade);
      if (name) names.add(name);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [accountTrades]);

  const performance = useMemo(() => calculatePerformance(closedTrades), [closedTrades]);
  const excursionAnalytics = useMemo(
    () => calculateTradeExcursionAnalytics(closedTrades, historicalExcursions),
    [closedTrades, historicalExcursions],
  );
  const { weakest, strongest } = buildKeyInsights(closedTrades);
  const hasEnoughInsightData = Boolean(weakest && strongest);
  const sessionEdgeData = buildSessionEdgeData(closedTrades);
  const efficiencyStats = buildEfficiencyStats(closedTrades);


  if (!userDetails) {
    return <DashboardLoadingState />;
  }

  return (
    <section className={`${styles.dashboard} app-page`}>
      <TradingDashboard
        accountDetails={accountDetails}
        performance={performance}
        outcomeCounts={outcomeCounts}
        dateFilter={dateFilter}
        setDateFilter={setDateFilter}
        strategyFilter={strategyFilter}
        setStrategyFilter={setStrategyFilter}
        strategyOptions={strategyOptions}
      />
      {liveSummary.openPositions > 0 ? (
        <LiveTradingSection
          trades={openTrades}
          metrics={unrealizedMetrics}
          summary={liveSummary}
        />
      ) : null}

      <section className={styles.chartSection}>
        <div className={styles.sectionHeader}>
          <h2>Equity &amp; Trade Distribution</h2>
        </div>
        <div className={styles.tradingperformance}>
          <div className={styles.chartCard}>
            <h3>Equity Curve</h3>
            {chartsLoading ? (
              <SkeletonChart height={280} showLegend={false} />
            ) : (
              <EquityCurveChart trades={closedTrades} />
            )}
          </div>
          <div className={styles.chartCard}>
            <h3>Trade Outcomes</h3>
            {chartsLoading ? (
              <SkeletonChart height={280} showLegend={false} />
            ) : (
              <WinLossChart trades={closedTrades} performance={performance} />
            )}
          </div>
        </div>
      </section>

      <section className={styles.insightsSection}>
        <h2>
          Key <span className={styles.span}>Insights</span>
        </h2>
        {!hasEnoughInsightData ? (
          <div className={styles.insightFallback}>
            Not enough data to generate insights yet
          </div>
        ) : (
          <div className={styles.insightsGrid}>
            <article className={styles.insightCard}>
              <h3>Top Performing Edge</h3>
              <p className={styles.insightMeta}>
                {strongest.pair} — {strongest.session} — {strongest.direction} — {strongest.total} trades
              </p>
              <p className={styles.insightValue}>
                Win Rate: <span>{(strongest.winRate || 0).toFixed(0)}%</span>
              </p>
              <p className={styles.insightValue}>
                Total P&amp;L: <span className={strongest.totalPnL < 0 ? styles.loss : styles.profit}>{formatPnl(strongest.totalPnL)}</span>
              </p>
              <p className={styles.insightNote}>
                {strongest.totalPnL > 0
                  ? "This setup is contributing positive realized P&L."
                  : strongest.totalPnL < 0
                    ? "This is the strongest relative edge, though realized P&L remains negative."
                    : "This setup is currently at realized breakeven."}
              </p>
            </article>
            <article className={styles.insightCard}>
              <h3>Leak Alert</h3>
              <p className={styles.insightMeta}>
                {weakest.pair} — {weakest.session} — {weakest.direction} — {weakest.total} trades
              </p>
              <p className={styles.insightValue}>
                Win Rate: <span>{(weakest.winRate || 0).toFixed(0)}%</span>
              </p>
              <p className={styles.insightValue}>
                Total P&amp;L: <span className={weakest.totalPnL < 0 ? styles.loss : styles.profit}>{formatPnl(weakest.totalPnL)}</span>
              </p>
              <p className={styles.insightNote}>
                {weakest.totalPnL < 0
                  ? "Review this pattern; it is currently reducing realized P&L."
                  : weakest.totalPnL > 0
                    ? "This pattern has positive realized P&L despite the lower relative win rate."
                    : "Review this pattern; it has not added realized P&L in the selected period."}
              </p>
            </article>
          </div>
        )}
      </section>

      <section className={styles.chartSection}>
        <div className={styles.sectionHeader}>
          <h2>P&amp;L &amp; Excursion</h2>
        </div>
        <div className={styles.tradingperformance}>
          <div className={styles.chartCard}>
            <h3>P&amp;L Per Trade</h3>
            {chartsLoading ? (
              <SkeletonChart height={280} showLegend={false} />
            ) : (
              <PnLChart trades={closedTrades} />
            )}
          </div>
          <section className={`${styles.overviewCard} ${styles.excursionSection}`}>
            <h2>Trade Excursion Analytics</h2>
            <div className={styles.excursionMetricsGrid}>
              <DashboardMetric
                label="Average MFE (R)"
                value={formatR(excursionAnalytics.averageMfeR)}
                infoText="Maximum Favorable Excursion. The greatest unrealized profit a trade reached while it was open, measured from entry."
                detail={`${excursionAnalytics.mfeSamples} valid closed-trade samples`}
              />
              <DashboardMetric
                label="Average MAE (R)"
                value={formatR(excursionAnalytics.averageMaeR)}
                infoText="Maximum Adverse Excursion. The greatest unrealized loss a trade experienced while it was open, measured from entry."
                detail={`${excursionAnalytics.maeSamples} valid closed-trade samples`}
              />
              <DashboardMetric
                label="Average MFE Captured (%)"
                value={formatAvailablePercent(
                  excursionAnalytics.averageMfeCapturedPercent,
                )}
                detail={`${excursionAnalytics.capturedSamples} valid closed-trade samples`}
              />
            </div>
          </section>
        </div>
      </section>

      <section className={styles.advancedSection}>
        <div className={styles.sectionHeader}>
          <h2>
            Edge &amp; Execution Diagnostics
          </h2>
        </div>

        <div className={styles.advancedGrid}>
          <article className={styles.chartCard}>
            <h3>Session Edge Breakdown</h3>
            {sessionEdgeData.length === 0 ? (
              <p className={styles.chartLoadingText}>No session data available yet.</p>
            ) : (
              <div className={styles.sessionChartWrap}>
                <ResponsiveContainer width="100%" height={290}>
                  <BarChart data={sessionEdgeData} margin={{ top: 8, right: 12, left: 6, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.18)" />
                    <XAxis
                      dataKey="session"
                      tick={{ fill: "#64748b", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickMargin={10}
                      padding={{ left: 8, right: 8 }}
                    />
                    <YAxis
                      yAxisId="pnl"
                      tick={{ fill: "#64748b", fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      tickMargin={8}
                      tickFormatter={formatAxisCurrency}
                    />
                    <YAxis
                      yAxisId="win"
                      orientation="right"
                      domain={[0, 100]}
                      tick={{ fill: "#64748b", fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      tickMargin={8}
                      tickFormatter={(value) => `${value}%`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--chart-tooltip-bg)",
                        border: "1px solid var(--chart-tooltip-border)",
                        borderRadius: "12px",
                      }}
                      formatter={(value, name) => {
                        if (name === "Win Rate") return [`${Number(value).toFixed(2)}%`, name];
                        return [formatCurrency(value), name];
                      }}
                    />
                    <Bar yAxisId="pnl" dataKey="totalPnL" name="PnL" fill="var(--accent-primary)" radius={[6, 6, 0, 0]} />
                    <Bar yAxisId="win" dataKey="winRate" name="Win Rate" fill="var(--color-profit)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </article>

          <article className={styles.chartCard}>
            <h3>Long vs. Short Win Rate</h3>
            {chartsLoading ? (
              <SkeletonChart height={280} showLegend={false} />
            ) : (
              <DirectionChart trades={closedTrades} />
            )}
          </article>

          <article className={styles.chartCard}>
            <h3>Execution &amp; Duration</h3>
            <div className={styles.efficiencyGrid}>
              <div className={styles.efficiencyItem}>
                <span>Average Trade Duration</span>
                <strong>{efficiencyStats.averageDurationHours > 0 ? `${efficiencyStats.averageDurationHours.toFixed(2)}h` : "—"}</strong>
              </div>
              <div className={styles.efficiencyItem}>
                <span>Holding Window</span>
                <strong>{efficiencyStats.bucket}</strong>
              </div>
              <div className={styles.efficiencyItem}>
                <span>Duration Samples</span>
                <strong>{efficiencyStats.sampledTrades}</strong>
              </div>
            </div>
          </article>

          <article className={styles.chartCard}>
            <h3>Risk Overview</h3>
            {chartsLoading ? (
              <SkeletonChart height={280} showLegend={false} />
            ) : (
              <RiskChart trades={closedTrades} performance={performance} />
            )}
          </article>
        </div>
      </section>

    </section>
  );
};

const DashboardLoadingState = () => {
  return (
    <section className={`${styles.dashboard} app-page`}>
      <header className={`${styles.pageHero} app-page-heading`}>
        <SkeletonText className={styles.skeletonTitle} lines={1} width="260px" height={28} />

        <div className={styles.tradingdata}>
          <div className={styles.tradingdatal}>
            <SkeletonCard className={styles.metricSkeletonCard} rows={1} withHeader={false} />
            <SkeletonCard className={styles.metricSkeletonCard} rows={1} withHeader={false} />
            <SkeletonCard className={styles.metricSkeletonCard} rows={1} withHeader={false} />
            <SkeletonCard className={styles.metricSkeletonCard} rows={1} withHeader={false} />
          </div>

          <div className={styles.tradingdatar}>
            <SkeletonText lines={6} width={["55%", "100%", "92%", "100%", "86%", "72%"]} />
          </div>
        </div>
      </header>

      <div className={styles.sectionHeader}>
        <SkeletonText lines={1} width="220px" height={24} />
        <SkeletonCard className={styles.toggleSkeleton} rows={1} withHeader={false} />
      </div>

      <div className={styles.tradingperformance}>
        {Array.from({ length: 2 }).map((_, index) => (
          <div key={`dashboard-skeleton-chart-${index}`} className={styles.chartCard}>
            <SkeletonText lines={1} width="50%" height={18} />
            <SkeletonChart height={280} showLegend={false} />
          </div>
        ))}
      </div>
    </section>
  );
};

const TradingDashboard = ({
  accountDetails,
  performance,
  outcomeCounts,
  dateFilter,
  setDateFilter,
  strategyFilter,
  setStrategyFilter,
  strategyOptions,
}) => {
  const initialCapital = Number(accountDetails?.initialCapital || 0);
  const totalPnl = Number(performance.totalPnL || 0);
  const growthPercent = initialCapital > 0 ? (totalPnl / initialCapital) * 100 : 0;
  const balanceDetail =
    initialCapital > 0
      ? `Initial ${formatCurrency(initialCapital)} · Balance ${formatCurrency(accountDetails?.currentBalance || 0)} · Selected P&L growth ${growthPercent >= 0 ? "+" : ""}${formatPercent(growthPercent)}`
      : `Balance ${formatCurrency(accountDetails?.currentBalance || 0)} · Initial capital unavailable`;

  const kpiCards = [
    {
      label: "Net Realized P&L",
      value: formatCurrency(performance.totalPnL),
      toneClass:
        Number(performance.totalPnL || 0) >= 0 ? styles.kpiGreen : styles.kpiRed,
      detail: balanceDetail,
    },
    {
      label: "Expectancy",
      value: formatR(performance.expectancyRR),
      detail: `${formatCurrency(performance.expectancyPnL)} / trade`,
      toneClass: styles.kpiAmber,
      infoText: "Average expected profit or loss per trade, expressed in R and currency.",
    },
    {
      label: "Win Rate",
      value: `${Number(performance.winRate || 0).toFixed(2)}%`,
      detail: `${outcomeCounts.wins} W · ${outcomeCounts.losses} L · ${outcomeCounts.breakevens} BE`,
      toneClass: styles.kpiGreen,
    },
    {
      label: "Avg Realized R:R",
      value: `1:${Number(performance.averageRR || 0).toFixed(2)}R`,
      toneClass: styles.kpiBlue,
      infoText:
        "Average realized risk-to-reward ratio across the selected closed trades.",
    },
  ];

  return (
    <header className={`${styles.pageHero} app-page-heading`}>
      <div className={styles.dashboardHeaderRow}>
        <h1 className="app-page-title">
          Trading <span className={styles.span}>Dashboard</span>
        </h1>
        <div className={styles.dashboardFilters} aria-label="Dashboard filters">
          <div className={styles.dateFilterGroup} role="group" aria-label="Date range">
            {DATE_FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={dateFilter === option.value ? styles.activeFilter : styles.filterButton}
                onClick={() => setDateFilter(option.value)}
                aria-pressed={dateFilter === option.value}
              >
                {option.label}
              </button>
            ))}
          </div>
          <label className={styles.strategyFilter}>
            <select value={strategyFilter} onChange={(event) => setStrategyFilter(event.target.value)}>
              <option value="">All Strategies</option>
              {strategyOptions.map((strategy) => (
                <option key={strategy} value={strategy}>{strategy}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className={styles.kpiGrid}>
        {kpiCards.map((item) => (
          <article key={item.label} className={`${styles.kpiCard} ${item.toneClass}`}>
            <p className={styles.metricLabel}>
              {item.label}
              {item.infoText ? (
                <InfoTooltip label={item.label} text={item.infoText} />
              ) : null}
            </p>
            <strong>{item.value}</strong>
            {item.detail ? (
              <small className={styles.liveTableNote}>{item.detail}</small>
            ) : null}
          </article>
        ))}
      </div>
    </header>
  );
};

const DashboardMetric = ({ label, value, infoText, detail }) => (
  <div className={styles.overviewItem}>
    <span className={styles.metricLabel}>
      {label}
      {infoText ? <InfoTooltip label={label} text={infoText} /> : null}
    </span>
    <strong>{value}</strong>
    {detail ? <small className={styles.liveTableNote}>{detail}</small> : null}
  </div>
);

const LiveTradingSection = ({ trades, metrics, summary }) => {
  const [listState, setListState] = useState({ trades, loadedCount: 4 });
  const loadedCount =
    listState.trades === trades ? listState.loadedCount : 4;

  const loadedTrades = trades.slice(0, loadedCount);
  const remainingCount = trades.length - loadedTrades.length;

  return (
    <section className={styles.liveTradingSection} aria-labelledby="live-trading-title">
      <h2 id="live-trading-title">
        Live <span className={styles.span}>Trading</span>
      </h2>
    <div className={styles.liveMetricsGrid}>
      <DashboardMetric
        label="Open Positions"
        value={summary.openPositions}
      />
      <DashboardMetric
        label="Total Unrealized P&L"
        value={
          summary.totalUnrealizedPnl === null
            ? "Unavailable"
            : formatCurrency(summary.totalUnrealizedPnl)
        }
        infoText="The current floating profit or loss from your open trades. This value changes as market prices move and is not yet realized."
        detail={summary.pnlCoverage}
      />
      <DashboardMetric
        label="Average Unrealized R"
        value={formatR(summary.averageUnrealizedR)}
        detail={
          summary.rSamples > 0
            ? `${summary.rSamples} valid position${summary.rSamples === 1 ? "" : "s"}`
            : null
        }
      />
      <DashboardMetric
        label="Average MFE (R)"
        value={formatR(summary.averageMfeR)}
        infoText="Maximum Favorable Excursion. The greatest unrealized profit a trade reached while it was open, measured from entry."
      />
      <DashboardMetric
        label="Average MAE (R)"
        value={formatR(summary.averageMaeR)}
        infoText="Maximum Adverse Excursion. The greatest unrealized loss a trade experienced while it was open, measured from entry."
      />
    </div>

    {summary.openPositions > summary.pricedPositions ? (
      <p className={styles.liveTableNote}>
        Fresh prices are available for {summary.pricedPositions} of {summary.openPositions} open positions.
      </p>
    ) : null}

      {trades.length === 0 ? (
        <div className={styles.emptyPositions}>No open positions for the selected account and strategy.</div>
      ) : (
        <div className={styles.openPositionsTableWrap}>
          <table className={styles.openPositionsTable}>
            <thead>
              <tr>
                <th>Instrument</th>
                <th>Direction</th>
                <th>Entry Price</th>
                <th>Current Price</th>
                <th>Unrealized P&amp;L</th>
                <th>Unrealized R</th>
                <th>MFE (points/pips)</th>
                <th>MAE (points/pips)</th>
              </tr>
            </thead>
            <tbody>
              {loadedTrades.map((trade) => {
              const id = getDashboardTradeId(trade);
              const metric = id == null ? null : metrics[String(id)];
              const excursion = metric?.excursion ?? trade.excursions ?? null;
              const priceDisplay = resolveLivePriceDisplay(
                metric?.quote,
                metric?.currentPrice,
              );
              const direction = normalizeDirection(trade);
              const pnlClass = !isFiniteValue(metric?.pnl)
                ? styles.neutral
                : Number(metric.pnl) >= 0
                  ? styles.profit
                  : styles.loss;

              return (
                <tr key={String(id ?? `${trade.symbol}-${trade.entryTime}`)}>
                  <td>
                    <span className={styles.positionInstrument}>
                      {trade.symbol || trade.canonicalSymbol || "—"}
                    </span>
                    <span className={styles.positionMarket}>
                      {formatLabel(trade.marketType, "Market")}
                    </span>
                  </td>
                  <td>{direction}</td>
                  <td>{formatPrice(trade.entryPrice)}</td>
                  <td>
                    <span>{formatPrice(priceDisplay.price)}</span>
                    <span className={styles.positionMarket}>
                      {getQuoteStatusLabel(priceDisplay)}
                    </span>
                  </td>
                  <td className={pnlClass}>
                    {isFiniteValue(metric?.pnl) ? formatPnl(metric.pnl) : "Unavailable"}
                  </td>
                  <td>{formatR(metric?.r)}</td>
                  <td>{formatExcursionDistance(excursion, "mfe")}</td>
                  <td>{formatExcursionDistance(excursion, "mae")}</td>
                </tr>
              );
              })}
            </tbody>
          </table>
          {remainingCount > 0 ? (
            <button
              type="button"
              className={styles.loadMorePositions}
              onClick={() =>
                setListState((current) => ({
                  trades,
                  loadedCount: getNextOpenPositionCount(
                    current.trades === trades ? current.loadedCount : 4,
                    trades.length,
                  ),
                }))
              }
            >
              Load {Math.min(4, remainingCount)} more positions ({remainingCount} remaining)
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
};
