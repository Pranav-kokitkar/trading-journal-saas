import { useState, useEffect, useContext } from "react";
import { useLocation } from "react-router-dom";
import styles from "../../../styles/tradehistory.module.css";
import { useTrades } from "../../../store/TradeContext";
import { TradeCard } from "./TradeCard";
import { Pagination } from "../../Pagination";
import { useAuth } from "../../../store/Auth";
import { AccountContext } from "../../../context/AccountContext";
import { SkeletonCard, SkeletonInput, SkeletonTableRow, SkeletonText } from "../../ui/skeleton/Skeleton";
import { TradeHistoryTradeModal } from "./TradeHistoryTradeModal";
import { useUnrealizedMetrics } from "../../../hooks/useUnrealizedMetrics";

const defaultFilters = {
  symbol: "",
  sortBy: "date",
  marketType: "",
  status: "",
  result: "",
  direction: "",
  strategy: "",
  tag: "",
  pnlOperator: ">",
  pnlValue: "",
  rrOperator: ">",
  rrValue: "",
  startDate: "",
  endDate: "",
  startTradeNumber: "",
  endTradeNumber: "",
  accountId: "", // ✅ ONLY ADDITION
  includeImported: true,
};

export const TradeHistory = () => {
  const location = useLocation();
  const {
    trades = [],
    refreshTrades,
    includeImportedTrades,
    page,
    setPage,
    totalPages,
    loading,
    totalTrades,
  } = useTrades();
  const unrealizedMetrics = useUnrealizedMetrics(trades);

  const [filters, setFilters] = useState(() => ({
    ...defaultFilters,
    ...(location.state?.filters || {}),
  }));
  const [strategies, setStrategies] = useState([]);
  const [tags, setTags] = useState([]);
  const [showProTooltip, setShowProTooltip] = useState(null);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [selectedTrade, setSelectedTrade] = useState(null);

  const { isAuthLoading, isPro, authorizationToken } = useAuth();
  const { accounts, accountDetails } = useContext(AccountContext);
  const restorePage = location.state?.page;

  /** ---------------- FILTER HANDLERS ---------------- */
  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters((prev) => {
      setPage(1);
      return { ...prev, [name]: value };
    });
  };

  const handleProFeatureClick = (field) => (e) => {
    if (!isPro) {
      e.preventDefault();
      setShowProTooltip(field);
      setTimeout(() => setShowProTooltip(null), 3000);
    }
  };

  const handleClearFilters = () => {
    setPage(1);
    setFilters({
      ...defaultFilters,
      accountId: accountDetails?._id || "",
      includeImported: includeImportedTrades,
    });
  };

  const handleDateInputOpen = (e) => {
    const input = e.currentTarget;
    if (typeof input.showPicker === "function") {
      try {
        input.showPicker();
      } catch {
        // ignore if browser blocks programmatic open
      }
    }
  };

  const handleTradeClick = (trade) => {
    setSelectedTrade(trade);
  };

  const handleCloseTradeModal = () => {
    setSelectedTrade(null);
  };

  /** ---------------- FETCH ---------------- */
  useEffect(() => {
    if (!authorizationToken) return;

    const fetchFilterData = async () => {
      try {
        const [strategyRes, tagRes] = await Promise.all([
          fetch(`${(import.meta.env.VITE_API_URL || (import.meta.env.PROD ? window.location.origin : "http://localhost:3000"))}/api/strategy?all=true`, {
            headers: { Authorization: authorizationToken },
          }),
          fetch(`${(import.meta.env.VITE_API_URL || (import.meta.env.PROD ? window.location.origin : "http://localhost:3000"))}/api/tags?all=true`, {
            headers: { Authorization: authorizationToken },
          }),
        ]);

        const [strategyData, tagData] = await Promise.all([
          strategyRes.json(),
          tagRes.json(),
        ]);

        if (strategyRes.ok) setStrategies(Array.isArray(strategyData) ? strategyData : []);
        if (tagRes.ok) setTags(Array.isArray(tagData) ? tagData : []);
      } catch (err) {
        console.error("Failed to fetch strategy/tag filter data:", err);
      }
    };

    fetchFilterData();
  }, [authorizationToken]);

  useEffect(() => {
    setFilters((prev) => ({ ...prev, includeImported: includeImportedTrades }));
  }, [includeImportedTrades]);

  useEffect(() => {
    if (accountDetails?._id) {
      setFilters((prev) => ({ ...prev, accountId: accountDetails._id }));
    }
  }, [accountDetails?._id]);

  useEffect(() => {
    if (typeof restorePage === "number" && restorePage > 0 && restorePage !== page) {
      setPage(restorePage);
    }
  }, [restorePage, page, setPage]);

  useEffect(() => {
    refreshTrades(filters);
  }, [filters, page]);

  useEffect(() => {
    const refreshVisibleTrades = () => {
      if (document.visibilityState === "visible" && authorizationToken) {
        refreshTrades(filters);
      }
    };

    window.addEventListener("focus", refreshVisibleTrades);
    document.addEventListener("visibilitychange", refreshVisibleTrades);

    return () => {
      window.removeEventListener("focus", refreshVisibleTrades);
      document.removeEventListener("visibilitychange", refreshVisibleTrades);
    };
  }, [authorizationToken, filters, refreshTrades]);

  useEffect(() => {
    if (!selectedTrade) return;

    const selectedTradeId = selectedTrade._id ?? selectedTrade.id;
    const refreshedTrade = trades.find(
      (trade) => (trade._id ?? trade.id) === selectedTradeId,
    );

    if (refreshedTrade && refreshedTrade !== selectedTrade) {
      setSelectedTrade(refreshedTrade);
    }
  }, [selectedTrade, trades]);

  const filteredStrategies = filters.accountId
    ? strategies.filter((s) => s.accountId === filters.accountId)
    : strategies;

  const filteredTags = filters.accountId
    ? tags.filter((t) => t.accountId === filters.accountId)
    : tags;

  if (isAuthLoading) {
    return <TradeHistoryLoadingState />;
  }

  return (
    <section id="trade-history" className={styles.tardehistory}>
      <div className={styles.heading}>
        <h2 className={styles.title}>
          Trade <span>History</span>
        </h2>
        <p>Review and analyze all your trades here</p>
      </div>

      <div className={styles.tradehistorycontainer}>
        {/* ---------------- FILTER PANEL ---------------- */}
        <div className={styles.filter}>
          <h3>Filter & Search</h3>

          <div className={styles.dateFiltersRow}>
            <input
              type="date"
              name="startDate"
              value={filters.startDate}
              onChange={handleFilterChange}
              onClick={handleDateInputOpen}
              onFocus={handleDateInputOpen}
            />
            <input
              type="date"
              name="endDate"
              value={filters.endDate}
              onChange={handleFilterChange}
              onClick={handleDateInputOpen}
              onFocus={handleDateInputOpen}
            />
          </div>

          <div className={styles.primaryFiltersGrid}>
            <select
              name="accountId"
              value={filters.accountId}
              onChange={handleFilterChange}
              disabled={accounts.length === 0}
            >
              <option value="">
                {accounts.length === 0
                  ? "Create an account first"
                  : "All Accounts"}
              </option>
              {accounts.map((acc) => (
                <option key={acc._id} value={acc._id}>
                  {acc.name}
                </option>
              ))}
            </select>

            <input
              type="text"
              name="symbol"
              placeholder="Search symbol..."
              value={filters.symbol}
              onChange={handleFilterChange}
            />

            <select
              name="result"
              value={filters.result}
              onChange={handleFilterChange}
            >
              <option value="">All Result</option>
              <option value="win">Win</option>
              <option value="loss">Loss</option>
              <option value="breakeven">Breakeven</option>
            </select>

            <select
              name="direction"
              value={filters.direction}
              onChange={handleFilterChange}
            >
              <option value="">All Direction</option>
              <option value="long">Long</option>
              <option value="short">Short</option>
            </select>

            <select
              name="sortBy"
              value={filters.sortBy}
              onChange={handleFilterChange}
            >
              <option value="date">Sort by: Date</option>
              <option value="pnl">Sort by: PnL</option>
              <option value="rr">Sort by: RR</option>
            </select>
          </div>

          <button
            type="button"
            className={styles.moreFiltersToggle}
            onClick={() => setShowAdvancedFilters((prev) => !prev)}
            aria-expanded={showAdvancedFilters}
          >
            {showAdvancedFilters ? "Show Less ↑" : "View More Filters ↓"}
          </button>

          {showAdvancedFilters && (
            <div className={styles.advancedFilters}>
              <div className={styles.advancedTopRow}>
                <select
                  name="marketType"
                  value={filters.marketType}
                  onChange={handleFilterChange}
                >
                  <option value="">All Market</option>
                  <option value="forex">Forex</option>
                  <option value="crypto">Crypto</option>
                  <option value="stocks">Stocks</option>
                </select>

                <select
                  name="status"
                  value={filters.status}
                  onChange={handleFilterChange}
                >
                  <option value="">All Status</option>
                  <option value="live">Live</option>
                  <option value="exited">Exited</option>
                </select>

                <select
                  name="strategy"
                  value={filters.strategy}
                  onChange={handleFilterChange}
                >
                  <option value="">All Strategies</option>
                  {filteredStrategies.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name}
                    </option>
                  ))}
                </select>

                <select name="tag" value={filters.tag} onChange={handleFilterChange}>
                  <option value="">All Tags</option>
                  {filteredTags.map((t) => (
                    <option key={t._id} value={t._id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.advancedMetricsRow}>
                <div className={styles.filterinputsec}>
                  <label>PnL</label>
                  <div className={styles.proInputWrapper}>
                    <select
                      name="pnlOperator"
                      value={filters.pnlOperator}
                      onChange={handleFilterChange}
                      onClick={handleProFeatureClick("pnl")}
                      disabled={!isPro}
                    >
                      <option value=">">&gt;</option>
                      <option value="<">&lt;</option>
                      <option value="=">=</option>
                    </select>

                    <input
                      type="number"
                      name="pnlValue"
                      placeholder="PnL"
                      value={filters.pnlValue}
                      onChange={handleFilterChange}
                      onClick={handleProFeatureClick("pnl")}
                      disabled={!isPro}
                    />

                    {showProTooltip === "pnl" && !isPro && (
                      <div className={styles.proTooltip}>
                        <span className={styles.tooltipIcon}>!</span>
                        This feature is available in Pro plan
                      </div>
                    )}
                  </div>
                </div>

                <div className={styles.filterinputsec}>
                  <label>RR</label>
                  <div className={styles.proInputWrapper}>
                    <select
                      name="rrOperator"
                      value={filters.rrOperator}
                      onChange={handleFilterChange}
                      onClick={handleProFeatureClick("rr")}
                      disabled={!isPro}
                    >
                      <option value=">">&gt;</option>
                      <option value="<">&lt;</option>
                      <option value="=">=</option>
                    </select>

                    <input
                      type="number"
                      name="rrValue"
                      placeholder="RR"
                      value={filters.rrValue}
                      onChange={handleFilterChange}
                      onClick={handleProFeatureClick("rr")}
                      disabled={!isPro}
                    />

                    {showProTooltip === "rr" && !isPro && (
                      <div className={styles.proTooltip}>
                        <span className={styles.tooltipIcon}>!</span>
                        This feature is available in Pro plan
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className={styles.filterActionRow}>
            <p>Showing {totalTrades} trades</p>
            <button type="button" onClick={handleClearFilters}>
              Clear Filters
            </button>
          </div>
        </div>

        {loading ? (
          <div className={styles.tradeListSkeleton}>
            {Array.from({ length: 6 }).map((_, index) => (
              <SkeletonTableRow key={`trade-row-skeleton-${index}`} columns={5} />
            ))}
          </div>
        ) : (
          <TradeCard
            savedTrade={trades}
            currentPage={page}
            onTradeClick={handleTradeClick}
            unrealizedMetrics={unrealizedMetrics}
          />
        )}

        <Pagination
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
        />

        <TradeHistoryTradeModal
          trade={selectedTrade}
          page={page}
          returnFilters={filters}
          unrealizedMetric={
            selectedTrade
              ? unrealizedMetrics[String(
                  selectedTrade._id ?? selectedTrade.id ?? selectedTrade.tradeNumber,
                )]
              : null
          }
          onClose={handleCloseTradeModal}
        />
      </div>
    </section>
  );
};

const TradeHistoryLoadingState = () => (
  <section id="trade-history" className={styles.tardehistory}>
    <div className={styles.heading}>
      <SkeletonText className={styles.headingSkeleton} lines={1} width="240px" height={34} />
      <SkeletonText lines={1} width="320px" />
    </div>

    <div className={styles.tradehistorycontainer}>
      <div className={styles.filter}>
        <SkeletonText lines={1} width="220px" height={18} />

        <div className={styles.filterSkeletonRow}>
          <SkeletonInput className={styles.filterSkeletonField} />
          <SkeletonInput className={styles.filterSkeletonField} />
          <SkeletonInput className={styles.filterSkeletonField} />
          <SkeletonInput className={styles.filterSkeletonField} />
          <SkeletonInput className={styles.filterSkeletonField} />
        </div>

        <div className={styles.filterSkeletonRow}>
          <SkeletonInput className={styles.filterSkeletonField} />
          <SkeletonInput className={styles.filterSkeletonField} />
          <SkeletonInput className={styles.filterSkeletonField} />
        </div>

        <SkeletonCard className={styles.summarySkeleton} rows={1} withHeader={false} />
      </div>

      <div className={styles.tradeListSkeleton}>
        {Array.from({ length: 6 }).map((_, index) => (
          <SkeletonTableRow key={`trade-auth-skeleton-${index}`} columns={5} />
        ))}
      </div>
    </div>
  </section>
);
