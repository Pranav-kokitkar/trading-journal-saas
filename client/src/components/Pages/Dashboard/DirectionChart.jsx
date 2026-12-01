// src/components/Pages/Dashboard/DirectionChart.jsx
import React from "react";
import styles from "./dashboard.module.css";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LabelList,
  Cell,
} from "recharts";

const chartVar = (name, fallback) => {
  if (typeof window === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
};

/**
 * Helper: read a property from a trade object trying multiple key variants.
 * Usage: read(trade, "tradeDirection", "tradedirection")
 */
const read = (obj, ...keys) => {
  if (!obj) return undefined;
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, k)) return obj[k];
    // try lowercase match
    const lower = k.toLowerCase();
    const found = Object.keys(obj).find((x) => x.toLowerCase() === lower);
    if (found) return obj[found];
  }
  return undefined;
};

const normalizeTradeDirection = (trade) => {
  const direction = String(
    read(trade, "tradeDirection", "tradedirection") || "",
  )
    .trim()
    .toLowerCase();
  if (direction === "long" || direction === "buy") return "long";
  if (direction === "short" || direction === "sell") return "short";
  return null;
};

const DirectionChart = ({ trades }) => {
  if (!Array.isArray(trades) || trades.length === 0) {
    return <p>No trades available for Direction chart.</p>;
  }

  // Normalize and filter only finished trades (if your Dashboard passes closedTrades, this is fine)
  // but still tolerate trades that might be passed unfiltered.
  const finishedStatuses = new Set(["closed", "exited"]);
  const finished = trades.filter((t) =>
    finishedStatuses.has(String(read(t, "tradeStatus") || "").toLowerCase())
  );

  // If finished array is empty, fallback to input trades (so chart shows something if caller already filtered)
  const source = finished.length > 0 ? finished : trades;

  // Separate Long and Short trades (case-insensitive, flexible keys)
  const longTrades = source.filter(
    (trade) => normalizeTradeDirection(trade) === "long"
  );
  const shortTrades = source.filter(
    (trade) => normalizeTradeDirection(trade) === "short"
  );

  // Count wins (case-insensitive)
  const longWins = longTrades.filter(
    (trade) =>
      String(read(trade, "tradeResult", "tradeResult") || "").toLowerCase() ===
      "win"
  ).length;
  const shortWins = shortTrades.filter(
    (trade) =>
      String(read(trade, "tradeResult", "tradeResult") || "").toLowerCase() ===
      "win"
  ).length;

  // Totals
  const longTotal = longTrades.length;
  const shortTotal = shortTrades.length;

  // Success rates (numbers)
  const longSuccessRate = longTotal ? (longWins / longTotal) * 100 : 0;
  const shortSuccessRate = shortTotal ? (shortWins / shortTotal) * 100 : 0;

  const data = [
    {
      direction: "Long",
      successRate: Number(longSuccessRate.toFixed(1)),
      total: longTotal,
      fill: chartVar("--color-profit", "var(--color-profit)"),
    },
    {
      direction: "Short",
      successRate: Number(shortSuccessRate.toFixed(1)),
      total: shortTotal,
      fill: chartVar("--color-loss", "var(--color-loss)"),
    },
  ];

  return (
    <div className={styles.chartcontainer}>
        <ResponsiveContainer width="100%" height={320}>
          <BarChart
            data={data}
            margin={{ top: 20, right: 20, left: 20, bottom: 10 }}
          >
            <CartesianGrid stroke={chartVar("--chart-grid", "var(--chart-grid)")} />
            <XAxis
              dataKey="direction"
              stroke={chartVar("--text-muted", "var(--text-muted)")}
              tick={{ fill: "#64748b", fontSize: 11 }}
              tickMargin={10}
              axisLine={false}
              tickLine={false}
              padding={{ left: 8, right: 8 }}
            />
            <YAxis
              domain={[0, 100]}
              tickFormatter={(val) => `${val}%`}
              stroke={chartVar("--text-muted", "var(--text-muted)")}
              tick={{ fill: "#64748b", fontSize: 12 }}
              tickMargin={8}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: chartVar("--chart-tooltip-bg", "var(--chart-tooltip-bg)"),
                border: `1px solid ${chartVar("--chart-tooltip-border", "var(--chart-tooltip-border)")}`,
                borderRadius: "12px",
                padding: "8px 12px",
              }}
              formatter={(value) => [`${value}%`, "Win Rate"]}
              labelFormatter={(label, payload) => {
                if (!payload || !payload[0]) return label;
                const total = payload[0].payload?.total ?? 0;
                const directionLabel = label === "Long" ? "Long" : "Short";
                return `${directionLabel} (Total: ${total})`;
              }}
              wrapperStyle={{ color: chartVar("--text-primary", "var(--text-primary)") }}
              labelStyle={{ color: chartVar("--text-primary", "var(--text-primary)") }}
            />
            <Bar dataKey="successRate" radius={[6, 6, 0, 0]}>
              {data.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.fill} />
              ))}
              <LabelList
                dataKey="total"
                position="top"
                formatter={(val) => (val > 0 ? `Total: ${val}` : "")}
                style={{
                  fill: chartVar("--text-primary", "var(--text-primary)"),
                  fontWeight: 500,
                }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>

      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <p className={styles.statLabel}>Long Win Rate</p>
          <p className={styles.statValue}>{longTotal ? Number(longSuccessRate.toFixed(2)) : 0}%</p>
        </div>
        <div className={styles.statCard}>
          <p className={styles.statLabel}>Short Win Rate</p>
          <p className={styles.statValue}>{shortTotal ? Number(shortSuccessRate.toFixed(2)) : 0}%</p>
        </div>
      </div>
    </div>
  );
};

export default DirectionChart;
