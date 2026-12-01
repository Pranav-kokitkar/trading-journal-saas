// src/components/Pages/Dashboard/PnLChart.jsx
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
  Cell,
} from "recharts";
import {
  getPnlChartData,
  getPnlDomain,
  getPnlExtremes,
} from "../../../utils/chartData";

const formatPnl = (value) =>
  `${value < 0 ? "-" : "+"}$${Math.abs(value).toFixed(2)}`;

const formatCurrency = (value) =>
  `${value < 0 ? "-$" : "$"}${Math.abs(value).toFixed(2)}`;

const formatAxisCurrency = (value) => {
  const amount = Math.round(Number(value) || 0);
  return `${amount < 0 ? "-$" : "$"}${Math.abs(amount).toLocaleString("en-US")}`;
};

const chartVar = (name, fallback) => {
  if (typeof window === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
};

const PnLChart = ({ trades }) => {
  const profitColor = chartVar("--color-profit", "var(--color-profit)");
  const lossColor = chartVar("--color-loss", "var(--color-loss)");
  const data = getPnlChartData(trades);
  const pnlDomain = getPnlDomain(data);
  const { bestTrade, worstTrade } = getPnlExtremes(data);

  if (data.length === 0) {
    return <p>No closed-trade P&amp;L data available.</p>;
  }

  return (
    <div className={styles.chartcontainer}>
      <div className={styles.chart} style={{ width: "100%", height: 320 }}>
        <ResponsiveContainer width="100%" height={320}>
          <BarChart
            data={data}
            margin={{ top: 20, right: 30, left: 10, bottom: 10 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              stroke={chartVar("--chart-grid", "var(--chart-grid)")}
            />
            <XAxis
              dataKey="tradeNumber"
              label={{ value: "Trade #", position: "insideBottom", offset: -5 }}
              tick={{ fill: "#64748b", fontSize: 11 }}
              tickMargin={10}
              axisLine={false}
              tickLine={false}
              padding={{ left: 8, right: 8 }}
              interval="preserveStartEnd"
            />
            <YAxis
              label={{ value: "PnL ($)", angle: -90, position: "insideLeft" }}
              tick={{ fill: "#64748b", fontSize: 12 }}
              tickMargin={8}
              axisLine={false}
              tickLine={false}
              domain={pnlDomain}
              tickFormatter={formatAxisCurrency}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: chartVar("--chart-tooltip-bg", "var(--chart-tooltip-bg)"),
                border: `1px solid ${chartVar("--chart-tooltip-border", "var(--chart-tooltip-border)")}`,
                borderRadius: "12px",
              }}
              formatter={(value) => [formatPnl(Number(value)), "PnL"]}
              labelFormatter={(label) => `Trade #${label}`}
            />
            <Bar dataKey="pnl">
              {data.map((entry, index) => (
                <Cell
                  key={`cell-${index}`}
                  fill={entry.pnl >= 0 ? profitColor : lossColor}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <p className={styles.statLabel}>Best Trade</p>
          <p className={styles.statValue}>
            {bestTrade === null ? "Unavailable" : formatCurrency(bestTrade)}
          </p>
        </div>
        <div className={styles.statCard}>
          <p className={styles.statLabel}>Worst Trade</p>
          <p className={styles.statValue}>
            {worstTrade === null ? "Unavailable" : formatCurrency(worstTrade)}
          </p>
        </div>
      </div>
    </div>
  );
};

export default PnLChart;
