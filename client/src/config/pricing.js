import { API_BASE_URL } from "./api";

export const GLOBAL_PRO_PRICING = {
  code: "global-pro",
  currency: "USD",
  amount: 3.99,
  amountInSubunits: 399,
  formattedAmount: "$3.99",
  symbol: "$",
  durationDays: 30,
};

export const fetchPricing = async () => {
  const response = await fetch(`${API_BASE_URL}/payment/pricing`);
  if (!response.ok) throw new Error("Unable to load pricing");
  return response.json();
};

export const formatLimit = (value) =>
  value === Infinity ? "Unlimited" : value.toLocaleString();
