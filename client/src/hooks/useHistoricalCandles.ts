import { useEffect, useMemo, useRef, useState } from "react";
import {
  fetchHistoricalCandlesForTrade,
  getHistoricalIntervalSeconds,
  type HistoricalCandle,
  type HistoricalCandleResult,
  type TradeLike,
  type TradeReplayTimeframe,
} from "../utils/binanceDatafeed";
import {
  calculateHistoricalExcursionMetrics,
  calculateExcursionRValues,
} from "../utils/unrealizedMetrics.js";

interface UseHistoricalCandlesState {
  candles: HistoricalCandle[];
  loading: boolean;
  error: string | null;
  metadata: HistoricalCandleResult | null;
}

const historicalCandlesCache = new Map<string, HistoricalCandleResult>();
const historicalCandlesInFlight = new Map<
  string,
  Promise<HistoricalCandleResult>
>();
const EMPTY_EXCURSIONS: Record<
  string,
  NonNullable<ReturnType<typeof calculateHistoricalExcursionMetrics>>
> = {};
const DASHBOARD_CANDLE_CONCURRENCY = 3;

const buildCacheKey = (trade: TradeLike | null | undefined) => {
  if (!trade) return "no-trade";

  return [
    trade._id ?? trade.id ?? trade.tradeNumber ?? "unknown",
    trade.symbol ?? "",
    trade.marketType ?? "",
    trade.entryTime ??
      trade.dateTime ??
      trade.dateNtime ??
      trade.tradeDate ??
      "",
    trade.exitTime ?? "",
  ].join("|");
};

const getHistoricalCandlesCacheKey = (
  trade: TradeLike,
  timeframe: TradeReplayTimeframe,
  strictExitWindow: boolean,
) =>
  `${buildCacheKey(trade)}|${timeframe}|${
    strictExitWindow ? "exit-bound" : "chart-window"
  }`;

const fetchCachedHistoricalCandles = (
  trade: TradeLike,
  timeframe: TradeReplayTimeframe,
  strictExitWindow: boolean,
) => {
  const cacheKey = getHistoricalCandlesCacheKey(
    trade,
    timeframe,
    strictExitWindow,
  );
  const cached = historicalCandlesCache.get(cacheKey);
  if (cached) return Promise.resolve(cached);

  const inFlight = historicalCandlesInFlight.get(cacheKey);
  if (inFlight) return inFlight;

  const request = fetchHistoricalCandlesForTrade(trade, {
    timeframe,
    strictExitWindow,
  })
    .then((result) => {
      historicalCandlesCache.set(cacheKey, result);
      return result;
    })
    .finally(() => {
      historicalCandlesInFlight.delete(cacheKey);
    });
  historicalCandlesInFlight.set(cacheKey, request);
  return request;
};

export const useHistoricalTradeExcursions = (trades: TradeLike[] = []) => {
  const candidates = useMemo(
    () =>
      trades.filter((trade) => {
        const status = String(trade?.tradeStatus || "").toLowerCase().trim();
        const mode = String(
          trade?.tradeMode || trade?.tradeType || trade?.trade_type || "",
        ).toLowerCase().trim();
        const saved = calculateExcursionRValues(trade, trade?.excursions);
        return (
          ["closed", "exited"].includes(status) &&
          mode !== "backtest" &&
          (trade?._id != null ||
            trade?.id != null ||
            trade?.tradeNumber != null) &&
          (saved.mfeR === null || saved.maeR === null) &&
          Boolean(trade?.exitTime) &&
          Boolean(trade?.entryTime ?? trade?.dateTime ?? trade?.dateNtime)
        );
      }),
    [trades],
  );
  const signature = useMemo(
    () =>
      candidates
        .map((trade) =>
          [
            buildCacheKey(trade),
            trade?.entryPrice ?? "",
            trade?.stoplossPrice ?? "",
            trade?.initialStoplossPrice ?? "",
            trade?.tradeDirection ?? trade?.tradedirection ?? "",
          ].join("|"),
        )
        .join(";"),
    [candidates],
  );
  const [state, setState] = useState<{
    signature: string;
    values: typeof EMPTY_EXCURSIONS;
  }>({ signature: "", values: EMPTY_EXCURSIONS });

  useEffect(() => {
    if (!candidates.length) {
      setState({ signature, values: EMPTY_EXCURSIONS });
      return;
    }

    let cancelled = false;
    const values: typeof EMPTY_EXCURSIONS = {};
    let nextIndex = 0;
    const loadNext = async () => {
      while (!cancelled) {
        const trade = candidates[nextIndex];
        nextIndex += 1;
        if (!trade) return;
        try {
          const result = await fetchCachedHistoricalCandles(
            trade,
            "1M",
            true,
          );
          const intervalSeconds = getHistoricalIntervalSeconds(result.interval);
          if (intervalSeconds === null || result.candles.length === 0) continue;
          const metrics = calculateHistoricalExcursionMetrics(
            trade,
            result.candles,
            intervalSeconds,
          );
          const id = trade._id ?? trade.id ?? trade.tradeNumber;
          if (metrics && id != null) values[String(id)] = metrics;
        } catch (error) {
          console.error("Failed to load historical trade excursions.", error);
        }
      }
    };

    const workers = Array.from(
      { length: Math.min(DASHBOARD_CANDLE_CONCURRENCY, candidates.length) },
      () => loadNext(),
    );
    Promise.all(workers).then(() => {
      if (!cancelled) setState({ signature, values });
    });

    return () => {
      cancelled = true;
    };
  }, [candidates, signature]);

  return state.signature === signature ? state.values : EMPTY_EXCURSIONS;
};

export const useHistoricalCandles = (
  trade: TradeLike | null | undefined,
  enabled = true,
  timeframe: TradeReplayTimeframe = "1M",
  options: { strictExitWindow?: boolean } = {},
) => {
  const cacheKey = useMemo(
    () =>
      trade
        ? getHistoricalCandlesCacheKey(
            trade,
            timeframe,
            Boolean(options.strictExitWindow),
          )
        : `${buildCacheKey(trade)}|${timeframe}|${
            options.strictExitWindow ? "exit-bound" : "chart-window"
          }`,
    [options.strictExitWindow, timeframe, trade],
  );
  const requestIdRef = useRef(0);

  const [state, setState] = useState<UseHistoricalCandlesState>({
    candles: [],
    loading: Boolean(trade && enabled),
    error: null,
    metadata: null,
  });

  useEffect(() => {
    if (!trade || !enabled) {
      setState({ candles: [], loading: false, error: null, metadata: null });
      return;
    }

    const cached = historicalCandlesCache.get(cacheKey);
    if (cached) {
      setState({
        candles: cached.candles,
        loading: false,
        error: cached.reason ?? null,
        metadata: cached,
      });
      return;
    }

    const requestId = ++requestIdRef.current;
    const abortController = new AbortController();

    setState((previous) => ({ ...previous, loading: true, error: null }));

    fetchHistoricalCandlesForTrade(trade, {
      signal: abortController.signal,
      timeframe,
      strictExitWindow: options.strictExitWindow,
    })
      .then((result) => {
        if (requestId !== requestIdRef.current) return;
        historicalCandlesCache.set(cacheKey, result);
        setState({
          candles: result.candles,
          loading: false,
          error: result.reason ?? null,
          metadata: result,
        });
      })
      .catch((error) => {
        if (
          requestId !== requestIdRef.current ||
          abortController.signal.aborted
        ) {
          return;
        }

        const message =
          error instanceof Error
            ? error.message
            : "Failed to load historical candles.";
        setState({
          candles: [],
          loading: false,
          error: message,
          metadata: null,
        });
      });

    return () => {
      abortController.abort();
    };
  }, [cacheKey, enabled, options.strictExitWindow, timeframe, trade]);

  return state;
};
