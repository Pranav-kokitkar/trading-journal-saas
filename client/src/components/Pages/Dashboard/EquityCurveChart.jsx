// src/components/Pages/Dashboard/EquityCurveChart.jsx
import React from "react";
import styles from "./dashboard.module.css";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";
import { getEquityCurveData } from "../../../utils/chartData";

const chartVar = (name, fallback) => {
  if (typeof window === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
};

const formatAxisCurrency = (value) => {
  const amount = Math.round(Number(value) || 0);
  return `${amount < 0 ? "-$" : "$"}${Math.abs(amount).toLocaleString("en-US")}`;
};

const EquityCurveChart = ({ trades }) => {
  const data = getEquityCurveData(trades);

  if (data.length === 0) {
    return <p>No historical balance data available.</p>;
  }

  const showDots = data.length <= 50;
  const balances = data.map((point) => point.y);
  const highestBalance = Math.max(...balances);
  const lowestBalance = Math.min(...balances);

  return (
    <div className={styles.chartcontainer}>
      {/* ✅ Give height directly to ResponsiveContainer */}
      <ResponsiveContainer width="100%" height={320}>
        <LineChart
          data={data}
          margin={{ top: 20, right: 30, left: 10, bottom: 10 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke={chartVar("--chart-grid", "var(--chart-grid)")}
          />
          <XAxis
            dataKey="x"
            label={{ value: "Trade #", position: "insideBottom", offset: -5 }}
            tick={{ fill: "#64748b", fontSize: 11 }}
            tickMargin={10}
            axisLine={false}
            tickLine={false}
            padding={{ left: 8, right: 8 }}
            interval="preserveStartEnd"
          />
          <YAxis
            label={{
              value: "Balance ($)",
              angle: -90,
              position: "insideLeft",
            }}
            tick={{ fill: "#64748b", fontSize: 12 }}
            tickMargin={8}
            axisLine={false}
            tickLine={false}
            tickFormatter={formatAxisCurrency}
            domain={["auto", "auto"]}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: chartVar("--chart-tooltip-bg", "var(--chart-tooltip-bg)"),
              border: `1px solid ${chartVar("--chart-tooltip-border", "var(--chart-tooltip-border)")}`,
              borderRadius: "12px",
            }}
            formatter={(value) => [`$${Number(value || 0).toFixed(2)}`, "Balance"]}
            labelFormatter={(label, payload) =>
              payload?.[0]?.payload?.label || `Trade #${label}`
            }
          />
          <Line
            type="monotone"
            dataKey="y"
            stroke={chartVar("--accent-primary", "var(--accent-primary)")}
            strokeWidth={2}
            dot={showDots}
            activeDot={{ r: 6 }}
          />
        </LineChart>
      </ResponsiveContainer>

      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <p className={styles.statLabel}>Highest Balance</p>
          <p className={styles.statValue}>${highestBalance.toFixed(2)}</p>
        </div>
        <div className={styles.statCard}>
          <p className={styles.statLabel}>Lowest Balance</p>
          <p className={styles.statValue}>${lowestBalance.toFixed(2)}</p>
        </div>
      </div>
    </div>
  );
};

export default EquityCurveChart;
