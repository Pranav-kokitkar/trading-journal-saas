// src/components/Pages/Dashboard/WinLossChart.jsx
import React from "react";
import styles from "./dashboard.module.css";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";

const chartVar = (name, fallback) => {
  if (typeof window === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
};

const WinLossChart = ({ trades, performance }) => {
  const colors = [
    chartVar("--color-profit", "var(--color-profit)"),
    chartVar("--color-loss", "var(--color-loss)"),
    chartVar("--accent-primary", "var(--accent-primary)"),
  ];

  if (trades.length === 0) {
    return <p>No trades available for win/loss chart.</p>;
  }

  // Aggregate data
  const wins = trades.filter(
    (trade) => String(trade.tradeResult || "").toLowerCase() === "win",
  ).length;
  const losses = trades.filter(
    (trade) => String(trade.tradeResult || "").toLowerCase() === "loss",
  ).length;
  const breakeven = trades.filter(
    (trade) => String(trade.tradeResult || "").toLowerCase() === "breakeven",
  ).length;

  const data = [
    { name: "Wins", value: wins },
    { name: "Losses", value: losses },
    { name: "Breakevens", value: breakeven },
  ];
  const total = Math.max(1, wins + losses + breakeven);

  return (
    <div className={styles.chartcontainer}>
      <div className={styles.donutChart} style={{ width: "100%", height: 320 }}>
        <ResponsiveContainer width="100%" height={320}>
          <PieChart>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius={72}
              outerRadius={110}
              paddingAngle={4}
              dataKey="value"
            >
              {data.map((entry, index) => (
                <Cell
                  key={`cell-${index}`}
                  fill={colors[index % colors.length]}
                />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                backgroundColor: chartVar("--chart-tooltip-bg", "var(--chart-tooltip-bg)"),
                border: `1px solid ${chartVar("--chart-tooltip-border", "var(--chart-tooltip-border)")}`,
                borderRadius: "12px",
              }}
              formatter={(value, name) => [`${value}`, name]}
              // labelFormatter is optional for PieChart
            />
          </PieChart>
        </ResponsiveContainer>
        <div className={styles.donutCenter} aria-label={`Win rate ${Number(performance?.winRate || 0).toFixed(2)} percent`}>
          <strong>{Number(performance?.winRate || 0).toFixed(2)}%</strong>
          <span>Win Rate</span>
        </div>
      </div>
      <div className={styles.quickdata}>
        {data.map((item, index) => (
          <p key={item.name}>
            <span style={{ color: colors[index % colors.length] }}>{item.name}</span>
            {`: ${item.value} (${((item.value / total) * 100).toFixed(1)}%)`}
          </p>
        ))}
      </div>
    </div>
  );
};

export default WinLossChart;
