import { useMemo, useState } from "react";
import styles from "./addtrade.module.css";
import {
  getInstrumentProviderLabel,
  searchInstruments,
} from "../../../utils/instrumentSymbols";

export const InstrumentSelector = ({
  marketType,
  trade,
  handleChange,
  onSelect,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const results = useMemo(
    () => searchInstruments(marketType, trade.symbol),
    [marketType, trade.symbol],
  );

  const closeWhenFocusLeaves = (event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setIsOpen(false);
    }
  };

  return (
    <div
      className={styles.inputGroup}
      onBlur={closeWhenFocusLeaves}
    >
      <label htmlFor="symbol">Instrument*</label>
      <div className={styles.instrumentSearchControl}>
        <input
          id="symbol"
          name="symbol"
          type="text"
          value={trade.symbol}
          placeholder={
            marketType ? "Search by name or symbol, or enter manually" : "Select market type first"
          }
          onChange={(event) => {
            handleChange(event);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          autoComplete="off"
          disabled={!marketType}
          required
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={Boolean(marketType && isOpen)}
          aria-controls="instrument-options"
        />

        {marketType && isOpen && (
          <div
            id="instrument-options"
            className={styles.instrumentOptions}
            role="listbox"
            aria-label="Instrument matches"
          >
            {results.length > 0 ? (
              results.map((instrument) => (
                <button
                  key={`${instrument.marketType}|${instrument.providerSymbol}`}
                  type="button"
                  className={styles.instrumentOption}
                  role="option"
                  aria-selected="false"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onSelect(instrument);
                    setIsOpen(false);
                  }}
                >
                  <span className={styles.instrumentOptionHeading}>
                    <strong>{instrument.name}</strong>
                    <span>{instrument.displaySymbol}</span>
                  </span>
                  <small>
                    {getInstrumentProviderLabel(instrument)} ·{" "}
                    {instrument.providerSymbol}
                  </small>
                </button>
              ))
            ) : (
              <p className={styles.instrumentNoResults}>
                {String(trade.symbol || "").trim()
                  ? "No curated matches. You can still enter a custom symbol; live metrics require a supported mapping and a fresh quote."
                  : "Type a name or symbol to search. Custom symbols can be entered manually."}
              </p>
            )}
          </div>
        )}
      </div>

      {trade.providerSymbol ? (
        <p className={styles.instrumentHelp}>
          {trade.instrumentName} · {getInstrumentProviderLabel(trade)} ·{" "}
          {trade.providerSymbol}. Quotes are displayed only when fresh provider
          data is available.
        </p>
      ) : (
        <p className={styles.instrumentHelp}>
          Manual symbols are saved; live metrics require a supported provider
          mapping and a fresh quote.
        </p>
      )}
    </div>
  );
};
