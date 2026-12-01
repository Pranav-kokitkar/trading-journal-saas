const SUPPORTED_QUOTES = [
  "USDT",
  "USDC",
  "FDUSD",
  "BUSD",
  "BTC",
  "ETH",
  "BNB",
  "TRY",
  "EUR",
];

const normalizeMarketType = (value) => String(value || "").trim().toLowerCase();

const FUTURES_POINT_VALUES = {
  ES: 50,
  NQ: 20,
  MES: 5,
  MNQ: 2,
};

const parseCryptoPair = (value) => {
  const symbol = String(value || "").trim().toUpperCase();
  const match = symbol.match(
    /^([A-Z0-9]{2,20})(?:\/|-)?(USDT|USDC|BUSD|USD)$/,
  );
  if (!match) return null;
  return { base: match[1], quote: match[2], symbol: `${match[1]}${match[2]}` };
};

export const getBinanceProviderSymbol = (instrument = {}) => {
  if (normalizeMarketType(instrument.marketType) !== "crypto") return null;

  const displayPair = parseCryptoPair(instrument.symbol);
  const canonicalPair = parseCryptoPair(instrument.canonicalSymbol);
  const pair = canonicalPair || displayPair;
  const providerSymbol = String(instrument.providerSymbol || "")
    .trim()
    .toUpperCase();
  const provider = normalizeMarketType(instrument.dataProvider);
  if (!pair || !displayPair || displayPair.symbol !== pair.symbol) return null;
  if (provider && provider !== "binance") return null;
  if (providerSymbol && providerSymbol !== pair.symbol) return null;
  return providerSymbol || pair.symbol;
};

export const getYahooForexProviderSymbol = (instrument = {}) => {
  const displayPair = String(instrument.symbol || "")
    .trim()
    .toUpperCase()
    .replace(/=X$/, "")
    .match(/^([A-Z]{3})(?:\/|-)?([A-Z]{3})$/);
  const canonicalPair = String(instrument.canonicalSymbol || "")
    .trim()
    .toUpperCase()
    .replace(/=X$/, "")
    .match(/^([A-Z]{3})(?:\/|-)?([A-Z]{3})$/);
  const pair = canonicalPair || displayPair;
  if (
    !pair ||
    !displayPair ||
    `${displayPair[1]}${displayPair[2]}` !== `${pair[1]}${pair[2]}`
  ) {
    return null;
  }

  const expectedSymbol = `${pair[1]}${pair[2]}=X`;
  const providerSymbol = String(instrument.providerSymbol || expectedSymbol)
    .trim()
    .toUpperCase();
  const provider = normalizeMarketType(instrument.dataProvider);
  return providerSymbol === expectedSymbol && (!provider || provider === "yahoo")
    ? expectedSymbol
    : null;
};

export const normalizeBinanceSymbol = (trade) => {
  const commodityProviderSymbol = getBinanceCommodityProviderSymbol(trade);
  if (commodityProviderSymbol) return commodityProviderSymbol;

  const provider = String(trade?.dataProvider || "").trim().toLowerCase();
  const providerSymbol = String(trade?.providerSymbol || "")
    .trim()
    .toUpperCase();
  if (providerSymbol) {
    return provider === "binance" &&
      getBinanceProviderSymbol({ ...trade, providerSymbol })
      ? providerSymbol
      : null;
  }

  const rawSymbol = String(trade?.symbol || "").trim().toUpperCase();
  if (!rawSymbol) return null;

  const normalized = rawSymbol.replace(/[^A-Z0-9/]/g, "");
  if (normalized.includes("/")) {
    const pair = normalized.replace("/", "");
    if (!pair.length) return null;
    if (pair.endsWith("USD") && !pair.endsWith("USDT")) {
      return `${pair.slice(0, -3)}USDT`;
    }
    return pair;
  }

  if (SUPPORTED_QUOTES.some((quote) => normalized.endsWith(quote))) {
    return normalized;
  }

  if (!normalizeMarketType(trade?.marketType).includes("crypto")) return null;
  if (normalized.endsWith("USD") && !normalized.endsWith("USDT")) {
    return `${normalized.slice(0, -3)}USDT`;
  }
  return `${normalized}USDT`;
};

const INSTRUMENTS = [
  {
    name: "Bitcoin",
    displaySymbol: "BTC/USD",
    canonicalSymbol: "BTCUSD",
    providerSymbol: "BTCUSD",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Bitcoin",
    displaySymbol: "BTC/USDT",
    canonicalSymbol: "BTCUSDT",
    providerSymbol: "BTCUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Ethereum",
    displaySymbol: "ETH/USD",
    canonicalSymbol: "ETHUSD",
    providerSymbol: "ETHUSD",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Ethereum",
    displaySymbol: "ETH/USDT",
    canonicalSymbol: "ETHUSDT",
    providerSymbol: "ETHUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Solana",
    displaySymbol: "SOL/USD",
    canonicalSymbol: "SOLUSD",
    providerSymbol: "SOLUSD",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Solana",
    displaySymbol: "SOL/USDT",
    canonicalSymbol: "SOLUSDT",
    providerSymbol: "SOLUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Ripple",
    displaySymbol: "XRP/USDT",
    canonicalSymbol: "XRPUSDT",
    providerSymbol: "XRPUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "BNB",
    displaySymbol: "BNB/USDT",
    canonicalSymbol: "BNBUSDT",
    providerSymbol: "BNBUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Cardano",
    displaySymbol: "ADA/USDT",
    canonicalSymbol: "ADAUSDT",
    providerSymbol: "ADAUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Dogecoin",
    displaySymbol: "DOGE/USDT",
    canonicalSymbol: "DOGEUSDT",
    providerSymbol: "DOGEUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "TRON",
    displaySymbol: "TRX/USDT",
    canonicalSymbol: "TRXUSDT",
    providerSymbol: "TRXUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Chainlink",
    displaySymbol: "LINK/USDT",
    canonicalSymbol: "LINKUSDT",
    providerSymbol: "LINKUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Avalanche",
    displaySymbol: "AVAX/USDT",
    canonicalSymbol: "AVAXUSDT",
    providerSymbol: "AVAXUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Polkadot",
    displaySymbol: "DOT/USDT",
    canonicalSymbol: "DOTUSDT",
    providerSymbol: "DOTUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Litecoin",
    displaySymbol: "LTC/USDT",
    canonicalSymbol: "LTCUSDT",
    providerSymbol: "LTCUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Bitcoin Cash",
    displaySymbol: "BCH/USDT",
    canonicalSymbol: "BCHUSDT",
    providerSymbol: "BCHUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Uniswap",
    displaySymbol: "UNI/USDT",
    canonicalSymbol: "UNIUSDT",
    providerSymbol: "UNIUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Cosmos",
    displaySymbol: "ATOM/USDT",
    canonicalSymbol: "ATOMUSDT",
    providerSymbol: "ATOMUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "NEAR Protocol",
    displaySymbol: "NEAR/USDT",
    canonicalSymbol: "NEARUSDT",
    providerSymbol: "NEARUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Shiba Inu",
    displaySymbol: "SHIB/USDT",
    canonicalSymbol: "SHIBUSDT",
    providerSymbol: "SHIBUSDT",
    marketType: "crypto",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Euro / US Dollar",
    displaySymbol: "EUR/USD",
    canonicalSymbol: "EURUSD",
    providerSymbol: "EURUSD=X",
    marketType: "forex",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "British Pound / US Dollar",
    displaySymbol: "GBP/USD",
    canonicalSymbol: "GBPUSD",
    providerSymbol: "GBPUSD=X",
    marketType: "forex",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "US Dollar / Japanese Yen",
    displaySymbol: "USD/JPY",
    canonicalSymbol: "USDJPY",
    providerSymbol: "USDJPY=X",
    marketType: "forex",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Australian Dollar / US Dollar",
    displaySymbol: "AUD/USD",
    canonicalSymbol: "AUDUSD",
    providerSymbol: "AUDUSD=X",
    marketType: "forex",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "US Dollar / Canadian Dollar",
    displaySymbol: "USD/CAD",
    canonicalSymbol: "USDCAD",
    providerSymbol: "USDCAD=X",
    marketType: "forex",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "US Dollar / Swiss Franc",
    displaySymbol: "USD/CHF",
    canonicalSymbol: "USDCHF",
    providerSymbol: "USDCHF=X",
    marketType: "forex",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "New Zealand Dollar / US Dollar",
    displaySymbol: "NZD/USD",
    canonicalSymbol: "NZDUSD",
    providerSymbol: "NZDUSD=X",
    marketType: "forex",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Euro / British Pound",
    displaySymbol: "EUR/GBP",
    canonicalSymbol: "EURGBP",
    providerSymbol: "EURGBP=X",
    marketType: "forex",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Euro / Japanese Yen",
    displaySymbol: "EUR/JPY",
    canonicalSymbol: "EURJPY",
    providerSymbol: "EURJPY=X",
    marketType: "forex",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "British Pound / Japanese Yen",
    displaySymbol: "GBP/JPY",
    canonicalSymbol: "GBPJPY",
    providerSymbol: "GBPJPY=X",
    marketType: "forex",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Apple",
    displaySymbol: "AAPL",
    canonicalSymbol: "AAPL",
    providerSymbol: "AAPL",
    marketType: "stocks",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Microsoft",
    displaySymbol: "MSFT",
    canonicalSymbol: "MSFT",
    providerSymbol: "MSFT",
    marketType: "stocks",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "NVIDIA",
    displaySymbol: "NVDA",
    canonicalSymbol: "NVDA",
    providerSymbol: "NVDA",
    marketType: "stocks",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Amazon",
    displaySymbol: "AMZN",
    canonicalSymbol: "AMZN",
    providerSymbol: "AMZN",
    marketType: "stocks",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Alphabet",
    displaySymbol: "GOOGL",
    canonicalSymbol: "GOOGL",
    providerSymbol: "GOOGL",
    marketType: "stocks",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Meta Platforms",
    displaySymbol: "META",
    canonicalSymbol: "META",
    providerSymbol: "META",
    marketType: "stocks",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Tesla",
    displaySymbol: "TSLA",
    canonicalSymbol: "TSLA",
    providerSymbol: "TSLA",
    marketType: "stocks",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "JPMorgan Chase",
    displaySymbol: "JPM",
    canonicalSymbol: "JPM",
    providerSymbol: "JPM",
    marketType: "stocks",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Visa",
    displaySymbol: "V",
    canonicalSymbol: "V",
    providerSymbol: "V",
    marketType: "stocks",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Gold (Tether Gold)",
    displaySymbol: "XAUUSD",
    canonicalSymbol: "XAUUSD",
    providerSymbol: "XAUTUSDT",
    marketType: "commodities",
    dataProvider: "binance",
    exchange: "Binance Spot",
  },
  {
    name: "Silver / US Dollar",
    displaySymbol: "XAGUSD",
    canonicalSymbol: "XAGUSD",
    providerSymbol: "SI=F",
    marketType: "commodities",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "WTI Crude Oil",
    displaySymbol: "USOIL",
    canonicalSymbol: "USOIL",
    providerSymbol: "CL=F",
    marketType: "commodities",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Brent Crude Oil",
    displaySymbol: "UKOIL",
    canonicalSymbol: "UKOIL",
    providerSymbol: "BZ=F",
    marketType: "commodities",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Natural Gas",
    displaySymbol: "NATGAS",
    canonicalSymbol: "NATGAS",
    providerSymbol: "NG=F",
    marketType: "commodities",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Dow Jones Industrial Average",
    displaySymbol: "US30",
    canonicalSymbol: "US30",
    providerSymbol: "^DJI",
    marketType: "indices",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Nasdaq 100 Index",
    displaySymbol: "US100",
    canonicalSymbol: "US100",
    providerSymbol: "^NDX",
    marketType: "indices",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "S&P 500 Index",
    displaySymbol: "US500",
    canonicalSymbol: "US500",
    providerSymbol: "^GSPC",
    marketType: "indices",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "DAX Index",
    displaySymbol: "GER40",
    canonicalSymbol: "GER40",
    providerSymbol: "^GDAXI",
    marketType: "indices",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "FTSE 100 Index",
    displaySymbol: "UK100",
    canonicalSymbol: "UK100",
    providerSymbol: "^FTSE",
    marketType: "indices",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "E-mini Nasdaq 100 (continuous front month)",
    displaySymbol: "NQ",
    canonicalSymbol: "NQ",
    providerSymbol: "NQ=F",
    marketType: "futures",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "E-mini S&P 500 (continuous front month)",
    displaySymbol: "ES",
    canonicalSymbol: "ES",
    providerSymbol: "ES=F",
    marketType: "futures",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Micro E-mini Nasdaq 100 (continuous front month)",
    displaySymbol: "MNQ",
    canonicalSymbol: "MNQ",
    providerSymbol: "MNQ=F",
    marketType: "futures",
    dataProvider: "yahoo",
    exchange: null,
  },
  {
    name: "Micro E-mini S&P 500 (continuous front month)",
    displaySymbol: "MES",
    canonicalSymbol: "MES",
    providerSymbol: "MES=F",
    marketType: "futures",
    dataProvider: "yahoo",
    exchange: null,
  },
];

export const getYahooMarketProviderSymbol = (instrument = {}) => {
  const market = normalizeMarketType(instrument.marketType);
  if (!["commodities", "indices", "futures"].includes(market)) return null;

  const symbol = String(instrument.symbol || "").trim().toUpperCase();
  const canonicalSymbol = String(instrument.canonicalSymbol || symbol)
    .trim()
    .toUpperCase();
  const catalogInstrument = INSTRUMENTS.find(
    (candidate) =>
      candidate.marketType === market &&
      candidate.canonicalSymbol === canonicalSymbol,
  );
  if (!catalogInstrument || catalogInstrument.dataProvider !== "yahoo") return null;
  const providerSymbol = String(
    instrument.providerSymbol || catalogInstrument?.providerSymbol || "",
  )
    .trim()
    .toUpperCase();
  const provider = normalizeMarketType(instrument.dataProvider);
  if (
    symbol !== canonicalSymbol ||
    providerSymbol !== catalogInstrument.providerSymbol ||
    (provider && provider !== "yahoo")
  ) {
    return null;
  }
  return catalogInstrument.providerSymbol;
};

export const getBinanceCommodityProviderSymbol = (instrument = {}) => {
  if (normalizeMarketType(instrument.marketType) !== "commodities") return null;

  const symbol = String(instrument.symbol || "").trim().toUpperCase();
  const canonicalSymbol = String(instrument.canonicalSymbol || symbol)
    .trim()
    .toUpperCase();
  const catalogInstrument = INSTRUMENTS.find(
    (candidate) =>
      candidate.marketType === "commodities" &&
      candidate.canonicalSymbol === canonicalSymbol &&
      candidate.dataProvider === "binance",
  );
  if (!catalogInstrument || symbol !== canonicalSymbol) return null;

  const providerSymbol = String(instrument.providerSymbol || "")
    .trim()
    .toUpperCase();
  const dataProvider = normalizeMarketType(instrument.dataProvider);
  const legacySymbols =
    canonicalSymbol === "XAUUSD" ? ["GC=F", "XAUUSD=X"] : [];
  if (
    (providerSymbol &&
      providerSymbol !== catalogInstrument.providerSymbol &&
      !legacySymbols.includes(providerSymbol)) ||
    (dataProvider &&
      dataProvider !== "binance" &&
      !(legacySymbols.includes(providerSymbol) && dataProvider === "yahoo"))
  ) {
    return null;
  }
  return catalogInstrument.providerSymbol;
};

export const getYahooMarketPointValue = (instrument = {}) => {
  if (normalizeMarketType(instrument.marketType) !== "futures") return 1;
  return FUTURES_POINT_VALUES[
    String(instrument.canonicalSymbol || instrument.symbol || "")
      .trim()
      .toUpperCase()
  ] || null;
};

export const findInstrumentBySymbol = (marketType, symbol) => {
  const market = normalizeMarketType(marketType);
  const searchTerm = String(symbol || "").trim().toUpperCase();
  if (!market || !searchTerm) return null;

  return (
    INSTRUMENTS.find(
      (instrument) =>
        instrument.marketType === market &&
        [
          instrument.displaySymbol,
          instrument.canonicalSymbol,
          instrument.providerSymbol,
        ].some((value) => value.toUpperCase() === searchTerm),
    ) || null
  );
};

export const searchInstruments = (marketType, query) => {
  const market = normalizeMarketType(marketType);
  const normalizedQuery = String(query || "").trim().toLowerCase();
  if (!market || !normalizedQuery) return [];

  return INSTRUMENTS.filter((instrument) => {
    if (instrument.marketType !== market) return false;
    return [
      instrument.name,
      instrument.displaySymbol,
      instrument.canonicalSymbol,
      instrument.providerSymbol,
      instrument.exchange,
    ].some((value) => String(value || "").toLowerCase().includes(normalizedQuery));
  });
};

export const getInstrumentProviderLabel = (instrument) => {
  const provider =
    instrument?.dataProvider === "binance" ? "Binance" : "Yahoo Finance";
  return instrument?.exchange
    ? `${provider} · ${instrument.exchange}`
    : provider;
};
