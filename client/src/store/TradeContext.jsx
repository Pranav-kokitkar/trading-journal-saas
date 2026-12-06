// src/store/TradeContext.jsx
import { useAuth } from "./Auth";
import { createContext, useContext, useState, useEffect, useRef } from "react";
import { UserContext } from "../context/UserContext";
import toast from "react-hot-toast";
import { AccountContext } from "../context/AccountContext";
import { API_BASE_URL } from "../config/api";

export const TradeContext = createContext();

export const TradeProvider = ({ children }) => {
  const userCtx = useContext(UserContext);
  if (!userCtx) {
    console.error(
      "TradeProvider: UserContext is undefined. Make sure <AccountProvider> wraps <TradeProvider>."
    );
  }
  const {user} = useAuth();
  const { updateAccount, accountDetails, getActiveAccount } = useContext(AccountContext);

  const [trades, setTrades] = useState([]);
  const [totalTrades, setTotalTrades] = useState(0);
  const [loading, setLoading] = useState(true);
  const [accountTrades, setAccountTrades] = useState([]);
  const [includeImportedTrades, setIncludeImportedTrades] = useState(true);

  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [limit, setLimit] = useState(12);

  const [trade, setTrade] = useState({
    id: "",
    tradeMode: "live",
    marketType: "",
    symbol: "",
    tradedirection: "",
    entryPrice: "",
    stoplossPrice: "",
    riskType: "",
    takeProfitPrice: "",
    showCosts: false,
    slippage: "",
    commission: "",
    entryTime: "",
    tradeStatus: "",
    exitedPrice: [{ price: "", volume: "" }],
    rr: "",
    pnl: "",
    tradeResult: "",
    riskamount: "",
    riskPercent: "",
    balanceAfterTrade: "",
    tradeNumber: "",
    dateNtime: "",
    tradeNotes: "",
    tradeGrade: "",
    tradeConfidence: "",
  });

  const { authorizationToken, isLoggedIn } = useAuth();

  const parseIncludeImported = (value, defaultValue = true) => {
    if (value === undefined || value === null || value === "") return defaultValue;
    if (typeof value === "boolean") return value;

    const normalized = String(value).trim().toLowerCase();
    if (["false", "0", "no", "off"].includes(normalized)) return false;
    if (["true", "1", "yes", "on"].includes(normalized)) return true;
    return defaultValue;
  };

  const isCapitalTrade = (tradeData) => {
    const status = String(tradeData?.tradeStatus || "").toLowerCase().trim();
    if (status === "missed") return false;

    const tradeMode = String(
      tradeData?.tradeMode || tradeData?.tradeType || tradeData?.trade_type || "",
    )
      .toLowerCase()
      .trim();

    return tradeMode !== "backtest";
  };

  const fetchJsonWithRetry = async (url, options = {}, retries = 2) => {
    const timeoutMs = 30000;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetch(url, {
          ...options,
          signal: controller.signal,
        });

        const data = await response.json().catch(() => null);
        clearTimeout(timeoutId);

        if (!response.ok) {
          throw new Error(data?.message || `Request failed with status ${response.status}`);
        }

        return data;
      } catch (error) {
        clearTimeout(timeoutId);

        const isLastAttempt = attempt === retries;
        const isAbort = error?.name === "AbortError";

        if (isLastAttempt || (!isAbort && error?.message?.includes("status"))) {
          throw error;
        }

        if (!isLastAttempt) {
          await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * 1500));
        }
      }
    }

    throw new Error("Request failed after retries");
  };

  async function getAllTrades(filters = {}) {
    if (!isLoggedIn || !authorizationToken) return;

    try {
      setLoading(true);

      // If filters override page/limit, use those; otherwise use state
      const queryPage = filters.page !== undefined ? filters.page : page;
      const queryLimit = filters.limit !== undefined ? filters.limit : limit;
      const shouldIncludeImported = parseIncludeImported(
        filters.includeImported,
        includeImportedTrades,
      );

      const params = new URLSearchParams({
        page: queryPage,
        limit: queryLimit,
        includeImported: shouldIncludeImported ? "true" : "false",
        ...Object.fromEntries(
          Object.entries(filters).filter(
            ([k]) => k !== "page" && k !== "limit" && k !== "includeImported",
          ),
        ),
      }).toString();

      const data = await fetchJsonWithRetry(
        `${API_BASE_URL}/trades?${params}`,
        {
          headers: { Authorization: authorizationToken },
        },
      );

      setTrades(Array.isArray(data?.trades) ? data.trades : []);
      setTotalPages(Number(data?.pagination?.totalPages || 0));
      setTotalTrades(data?.stats?.totalTrades ?? data?.stats?.filteredTrades ?? 0);
    } catch (err) {
      console.error("fetch trades error", err);
    } finally {
      setLoading(false);
    }
  }

  async function getAllAccountTrades(targetAccountId = accountDetails?._id, options = {}) {
    if (!isLoggedIn || !authorizationToken) return;

    if (!targetAccountId) {
      setAccountTrades([]);
      return;
    }

    try {
      const shouldIncludeImported = parseIncludeImported(
        options.includeImported,
        includeImportedTrades,
      );

      const allTrades = [];
      const pageLimit = 50;
      let currentPage = 1;
      let totalPagesToFetch = 1;

      do {
        const params = new URLSearchParams({
          page: currentPage,
          limit: pageLimit,
          accountId: targetAccountId,
          includeImported: shouldIncludeImported ? "true" : "false",
        }).toString();

        const data = await fetchJsonWithRetry(
          `${API_BASE_URL}/trades?${params}`,
          {
            headers: { Authorization: authorizationToken },
          },
        );

        const pageTrades = Array.isArray(data?.trades) ? data.trades : [];
        allTrades.push(...pageTrades);

        totalPagesToFetch = Number(data?.pagination?.totalPages || 1);
        currentPage += 1;
      } while (currentPage <= totalPagesToFetch);

      setAccountTrades(allTrades);
    } catch (err) {
      console.error("fetch account trades error", err);
      setAccountTrades([]);
    }
  }

  const AddTrade = async (normalizedTrade, screenshots = []) => {

    try {
      // ✅ Build FormData instead of raw JSON
      const formData = new FormData();

      // Append all normalizedTrade fields
      Object.entries(normalizedTrade).forEach(([key, value]) => {
        if (value === undefined || value === null) return;

        if (key === "tags") {
          // send tags as multiple fields so backend gets an array
          value.forEach((id) => formData.append("tags", id));
        } else if (key === "ruleSelfChecks") {
          formData.append(key, JSON.stringify(value));
        } else if (Array.isArray(value)) {
          // exitedPrice etc.
          formData.append(key, JSON.stringify(value));
        } else {
          formData.append(key, value);
        }
      });

      // The server applies the plan-specific screenshot limit.
      if (Array.isArray(screenshots)) {
        screenshots.forEach((file) => {
          if (file) {
            formData.append("screenshots", file);
          }
        });
      }

      const response = await fetch(
        `${API_BASE_URL}/trades/`,
        {
          method: "POST",
          headers: {
            Authorization: authorizationToken,
          },
          body: formData,
        }
      );

      let data = {};
      try {
        data = await response.json();
      } catch (err) {
        // ignore parse error
      }

      if (response.ok) {
        toast.success("Trade added succesfully");
        await getAllTrades();
        await getAllAccountTrades(
          normalizedTrade?.accountId || accountDetails?._id,
        );

        // Update account details after successful add
        try {
          if (typeof updateAccount === "function") {
            const shouldAffectAccount = isCapitalTrade(normalizedTrade);
            const pnlDelta = shouldAffectAccount
              ? Number(normalizedTrade.pnl || 0)
              : 0;
            await updateAccount({
              pnl: pnlDelta,
              deltaTrades: shouldAffectAccount ? 1 : 0,
            });
          }
          if (typeof getActiveAccount === "function") {
            await getActiveAccount();
          }
        } catch (err) {
        }

        // reset local trade state
        setTrade({
          id: "",
          tradeMode: "live",
          marketType: "",
          symbol: "",
          tradedirection: "",
          entryPrice: "",
          stoplossPrice: "",
          riskType: "",
          takeProfitPrice: "",
          showCosts: false,
          slippage: "",
          commission: "",
          entryTime: "",
          tradeStatus: "",
          exitedPrice: [{ price: "", volume: "" }],
          rr: "",
          pnl: "",
          tradeResult: "",
          riskamount: "",
          riskPercent: "",
          balanceAfterTrade: "",
          tradeNumber: "",
          dateNtime: "",
          tradeNotes: "",
          tradeGrade: "",
          tradeConfidence: "",
        });
      } else {
        toast.error("Failed to add trade");
      }
    } catch (error) {
      toast.error("Network or unexpected error, try re-Login");
    }
  };

  const closeTradeByID = async (
    id,
    exitedPrice,
    pnl,
    rr,
    tradeResult,
    balanceAfterTrade,
    tradeStatus
  ) => {
    try {
      const response = await fetch(
        `${(import.meta.env.VITE_API_URL || (import.meta.env.PROD ? window.location.origin : "http://localhost:3000"))}/api/trades/${id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            // ensure "Bearer " prefix if your token is raw
            Authorization: authorizationToken?.startsWith("Bearer ")
              ? authorizationToken
              : `Bearer ${authorizationToken}`,
          },
          body: JSON.stringify({
            exitedPrice,
            pnl,
            rr,
            tradeResult,
            balanceAfterTrade,
          }),
        }
      );

      // parse response safely
      let data;
      try {
        data = await response.json();
      } catch (e) {
        const text = await response.text();
        throw new Error(
          `Unexpected server response: ${text || response.status}`
        );
      }

      console.log("closeTradeByID response:", response.status, data);
      await getAllTrades();
      await getAllAccountTrades(accountDetails?._id);

      if (response.ok) {
        toast.success("Trade closed sucessfully");
      } else {
        toast.error("Failed to close tarde");
        const errMsg = data?.message || `HTTP ${response.status}`;
        throw new Error(errMsg);
      }

      // accept either { success:true, trade: {...} } or the trade doc itself
      const returnedTrade = data?.trade ?? data;
      if (!returnedTrade || Object.keys(returnedTrade).length === 0) {
        throw new Error("Server did not return updated trade.");
      }

      // update local trades state: replace matching trade by id/_id
      setTrades((prevTrades) =>
        prevTrades.map((t) =>
          String(t._id ?? t.id) === String(id) ? returnedTrade : t
        )
      );

      // return the updated trade so callers can use it
      return returnedTrade;
    } catch (err) {
      console.error("closeTradeByID error:", err);
      throw err;
    }
  };

  const deleteTradeByID = async (id, tradeData) => {

    try {
      const response = await fetch(
        `${(import.meta.env.VITE_API_URL || (import.meta.env.PROD ? window.location.origin : "http://localhost:3000"))}/api/trades/${id}`,
        {
          method: "DELETE",
          headers: {
            Authorization: authorizationToken,
          },
        }
      );
      if (response.ok) {
        toast.success("Trade deleted");
        try {
          if (typeof updateAccount === "function") {
            const shouldAffectAccount = isCapitalTrade(tradeData);
            const pnlToAdjust = shouldAffectAccount
              ? (-parseFloat(tradeData?.pnl || 0) || 0)
              : 0;
            await updateAccount({
              pnl: pnlToAdjust,
              deltaTrades: shouldAffectAccount ? -1 : 0,
            });
            await getAllTrades();
            await getAllAccountTrades(accountDetails?._id);
            if (typeof getActiveAccount === "function") {
              await getActiveAccount();
            }
          }
        } catch (err) {
          console.error("updateAccount failed on delete", err);
        }
      } else {
        toast.error("Failed to delete trade");
      }
    } catch (err) {
      toast.error("Failed to delete trade, try re-login");
    }
  }

  useEffect(() => {
    if (isLoggedIn && authorizationToken) {
      getAllTrades();
    }
  }, [isLoggedIn, authorizationToken, includeImportedTrades]);
  
  useEffect(() => {
    if (!isLoggedIn || !authorizationToken) {
      setAccountTrades([]);
      return;
    }

    getAllAccountTrades(accountDetails?._id, {
      includeImported: includeImportedTrades,
    });
  }, [isLoggedIn, authorizationToken, accountDetails?._id, includeImportedTrades]);

  return (
    <TradeContext.Provider
      value={{
        AddTrade,
        trades,
        trade,
        setTrade,
        refreshTrades: getAllTrades,
        refreshAllAccountTrades: getAllAccountTrades,
        closeTradeByID,
        deleteTradeByID,
        accountTrades,
        includeImportedTrades,
        setIncludeImportedTrades,
        page,
        setPage,
        loading,
        totalPages,
        totalTrades,
      }}
    >
      {children}
    </TradeContext.Provider>
  );
};

export const useTrades = () => useContext(TradeContext);
