export const tradeDirectionOptions = [
  { value: "long", label: "Long" },
  { value: "short", label: "Short" },
];

export const tradeSessionOptions = [
  { value: "london", label: "London" },
  { value: "newyork", label: "New York" },
  { value: "asia", label: "Asian" },
  { value: "sydney", label: "Sydney" },
  { value: "tokyo", label: "Tokyo" },
  { value: "european", label: "European" },
];

export const tradeGradeOptions = [
  { value: "C", confidence: 20 },
  { value: "B", confidence: 40 },
  { value: "B+", confidence: 60 },
  { value: "A", confidence: 80 },
  { value: "A+", confidence: 100 },
];

export const tradeConfidenceRange = { min: 0, max: 100, step: 1 };
